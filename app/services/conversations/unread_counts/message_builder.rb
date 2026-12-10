# rubocop:disable Metrics/AbcSize, Metrics/MethodLength
class Conversations::UnreadCounts::MessageBuilder
  BATCH_SIZE = 500
  REPLAY_BATCH_SIZE = 200
  COLUMNS = %i[id inbox_id assignee_id assignee_agent_bot_id team_id cached_label_list contact_id].freeze

  attr_reader :account

  def initialize(account, lock_manager: Redis::LockManager.new)
    @account = account
    @lock_manager = lock_manager
  end

  def build!
    return false unless acquire_lock!

    begin
      token = SecureRandom.hex(8)
      write_batches(token)
      store.rename_build!(account_id: account.id, token: token)
      replay_dirty!
      store.mark_ready!(account.id)
      token
    ensure
      @lock_manager.release(@lock_key, @lock_token)
    end
  end

  private

  # The lock is renewed after every batch (heartbeat), so a long rebuild keeps ownership
  # instead of expiring halfway and letting a second build run beside it.
  def acquire_lock!
    @lock_key = store.message_build_lock_key(account.id)
    @lock_token = @lock_manager.acquire(@lock_key, Conversations::UnreadCounts::BUILD_LOCK_TTL)
    @lock_token.present?
  end

  def renew_lock!
    return true if @lock_token.blank?

    renewed = @lock_manager.refresh(@lock_key, @lock_token, Conversations::UnreadCounts::BUILD_LOCK_TTL)
    raise Redis::LockManager::LockLost, "build lock lost for account #{account.id}" unless renewed

    true
  end

  def write_batches(token)
    unread_conversations.in_batches(of: BATCH_SIZE) do |batch|
      rows = batch.pluck(*COLUMNS)
      ids = rows.map(&:first)
      counts = ::Conversations::UnreadCounts::MessageTotals.for_conversations(
        account_id: account.id,
        conversation_ids: ids
      )

      entries = rows.filter_map do |row|
        count = counts[row.first].to_i
        next if count.zero?

        { conversation_id: row.first, count: count, fields: fields_for(row) }
      end

      store.write_build_totals(account_id: account.id, token: token, entries: entries)
      renew_lock!
    end
  end

  def replay_dirty!
    loop do
      ids = store.dirty_members(account_id: account.id, limit: REPLAY_BATCH_SIZE)
      break if ids.blank?

      replay_conversations(ids)
      renew_lock!
    end
  end

  # Replay must see the same rows the rebuild writes: a conversation that became
  # resolved (or read) while the build was running is not unread anymore, so it
  # is dropped from the rows below and zeroed as a removed id instead of being
  # re-added with a stale total.
  def replay_conversations(ids)
    ids = ids.map(&:to_i).uniq
    rows = unread_conversations(ids: ids).pluck(*COLUMNS)
    row_ids = rows.map(&:first)
    counts = ::Conversations::UnreadCounts::MessageTotals.for_conversations(
      account_id: account.id,
      conversation_ids: row_ids
    )

    rows.each do |row|
      store.sync_conversation(
        account_id: account.id,
        conversation_id: row.first,
        new_total: counts[row.first].to_i,
        fields: fields_for(row),
        track_dirty: false
      )
    end

    removed_ids = ids - rows.map(&:first)
    removed_ids.each do |id|
      store.sync_conversation(account_id: account.id, conversation_id: id, new_total: 0, fields: [], track_dirty: false)
    end
  end

  def fields_for(row)
    ::Conversations::UnreadCounts::ConversationScopeFields.for_row(
      row: row,
      label_ids_by_title: labels_by_title,
      group_contact_ids: group_contact_ids
    )
  end

  # Groups are conversations whose contact carries a WhatsApp group JID, the same
  # rule the conversation finder uses for the Groups tab. Resolved once per build.
  def group_contact_ids
    @group_contact_ids ||= Conversation.group_contact_ids(account).pluck(:id).to_set
  end

  def labels_by_title
    @labels_by_title ||= account.labels.pluck(:title, :id).to_h
  end

  def unread_conversations(ids: nil)
    relation = account.conversations
                      .open
                      .joins(:messages)
                      .merge(Message.incoming.reorder(nil))
                      .where(messages: { account_id: account.id })
                      .where(unread_since_last_seen_condition)
                      .distinct
    ids.present? ? relation.where(id: ids) : relation
  end

  def unread_since_last_seen_condition
    conversations = Conversation.arel_table
    messages = Message.arel_table

    conversations[:agent_last_seen_at].eq(nil).or(messages[:created_at].gt(conversations[:agent_last_seen_at]))
  end

  def store
    ::Conversations::UnreadCounts::MessageCountStore
  end
end

# rubocop:enable Metrics/AbcSize, Metrics/MethodLength
