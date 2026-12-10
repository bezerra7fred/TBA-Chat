# rubocop:disable Metrics/AbcSize, Metrics/MethodLength
class Conversations::UnreadCounts::MessageBuilder
  BATCH_SIZE = 500
  REPLAY_BATCH_SIZE = 200

  attr_reader :account

  def initialize(account)
    @account = account
  end

  def build!
    Redis::LockManager.new.with_lock(store.message_build_lock_key(account.id), Conversations::UnreadCounts::BUILD_LOCK_TTL) do
      token = SecureRandom.hex(8)
      write_batches(token)
      store.rename_build!(account_id: account.id, token: token)
      replay_dirty!
      store.mark_ready!(account.id)
      token
    end
  end

  private

  def write_batches(token)
    unread_conversations.in_batches(of: BATCH_SIZE) do |batch|
      rows = batch.pluck(:id, :inbox_id, :assignee_id, :assignee_agent_bot_id, :team_id, :cached_label_list)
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
    end
  end

  def replay_dirty!
    loop do
      ids = store.dirty_members(account_id: account.id, limit: REPLAY_BATCH_SIZE)
      break if ids.blank?

      replay_conversations(ids)
    end
  end

  def replay_conversations(ids)
    ids = ids.map(&:to_i).uniq
    rows = account.conversations
                  .where(id: ids)
                  .pluck(:id, :inbox_id, :assignee_id, :assignee_agent_bot_id, :team_id, :cached_label_list)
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
    ::Conversations::UnreadCounts::ConversationScopeFields.for_row(row: row, label_ids_by_title: labels_by_title)
  end

  def labels_by_title
    @labels_by_title ||= account.labels.pluck(:title, :id).to_h
  end

  def unread_conversations
    account.conversations
           .open
           .joins(:messages)
           .merge(Message.incoming.reorder(nil))
           .where(messages: { account_id: account.id })
           .where(unread_since_last_seen_condition)
           .distinct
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
