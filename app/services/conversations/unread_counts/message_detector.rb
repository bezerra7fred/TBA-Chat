# Compares the message counters with Postgres. The whole-account check compares the inbox
# family; the scope sample walks a rotating slice of unread conversations so assignee, team
# and label drift is caught too without reading every conversation on each run.
class Conversations::UnreadCounts::MessageDetector
  SAMPLE_SIZE = 500
  REPORTED_DIVERGENCES = 5
  GREEN_READINGS_TO_ENABLE = 2
  FAILURES_TO_DISABLE = 2
  COLUMNS = %i[id inbox_id assignee_id assignee_agent_bot_id team_id cached_label_list contact_id].freeze

  attr_reader :account

  def initialize(account)
    @account = account
  end

  def perform
    return not_ready unless store.ready?(account.id)

    result = audit
    store.record_detection!(account_id: account.id, green: result[:ok])
    disable_flag! if result[:ok] == false && store.failure_streak(account.id) >= FAILURES_TO_DISABLE

    result.merge(failure_streak: store.failure_streak(account.id))
  end

  private

  def not_ready
    { ok: false, reason: 'not_ready', sql: nil, redis: nil, scopes: [] }
  end

  def audit
    expected = ::Conversations::UnreadCounts::MessageTotals.account_total(account.id)
    actual = store.inbox_total(account.id)
    group_divergences = group_scope_divergences
    divergences = scope_divergences

    {
      ok: expected == actual && group_divergences.empty? && divergences.empty?,
      reason: reason_for(expected, actual, group_divergences, divergences),
      sql: expected,
      redis: actual,
      groups: group_divergences,
      scopes: divergences
    }
  end

  def reason_for(expected, actual, group_divergences, divergences)
    return nil if expected == actual && group_divergences.empty? && divergences.empty?
    return 'total_mismatch' if expected != actual
    return 'groups_mismatch' if group_divergences.any?

    'scope_mismatch'
  end

  def disable_flag!
    return unless account.feature_enabled?(::Conversations::UnreadCounts::Counter::MESSAGE_FEATURE_FLAG)

    account.disable_features!(:unread_message_badges)
  end

  def scope_divergences
    ids = sample_ids
    return [] if ids.blank?

    counts = ::Conversations::UnreadCounts::MessageTotals.for_conversations(account_id: account.id, conversation_ids: ids)
    rows = account.conversations.where(id: ids).pluck(*COLUMNS)
    entries = store.read_conversation_entries(account_id: account.id, conversation_ids: ids)

    rows.each_with_object([]) do |row, divergences|
      divergence = divergence_for(row, counts, entries)
      next if divergence.blank?

      divergences << divergence
      break divergences if divergences.size >= REPORTED_DIVERGENCES
    end
  end

  def divergence_for(row, counts, entries)
    id = row.first
    expected_count = counts[id].to_i
    expected_fields = ::Conversations::UnreadCounts::ConversationScopeFields.for_row(
      row: row,
      label_ids_by_title: label_ids_by_title,
      group_contact_ids: group_contact_ids
    )
    stored_count, stored_fields = parse_entry(entries[id.to_s])
    return if expected_count == stored_count && expected_fields.sort == stored_fields.sort

    { conversation_id: id, sql: expected_count, redis: stored_count }
  end

  def sample_ids
    cursor = store.audit_cursor(account.id)
    ids = unread_conversations
          .where(Conversation.arel_table[:id].gt(cursor))
          .order(:id)
          .limit(SAMPLE_SIZE)
          .pluck(:id)
    ids = unread_conversations.order(:id).limit(SAMPLE_SIZE).pluck(:id) if ids.empty?

    store.write_audit_cursor!(account_id: account.id, value: ids.last.to_i)
    ids
  end

  def parse_entry(entry)
    return [0, []] if entry.blank?

    count, fields = entry.split('|', 2)
    [count.to_i, fields.to_s.split(',').compact_blank]
  end

  def label_ids_by_title
    @label_ids_by_title ||= account.labels.pluck(:title, :id).to_h
  end

  # Groups are checked inbox by inbox, matching the GROUP::INBOX fields: a
  # whole-account total would hide a message counted under the wrong inbox.
  def group_scope_divergences
    expected = ::Conversations::UnreadCounts::MessageTotals.group_totals_by_inbox(
      account_id: account.id,
      group_contact_ids: Conversation.group_contact_ids(account)
    )
    actual = stored_groups_by_inbox

    (expected.keys | actual.keys).sort.filter_map do |inbox_id|
      next if expected[inbox_id].to_i == actual[inbox_id].to_i

      { inbox_id: inbox_id, sql: expected[inbox_id].to_i, redis: actual[inbox_id].to_i }
    end.first(REPORTED_DIVERGENCES)
  end

  def stored_groups_by_inbox
    entries = Redis::Alfred.with { |connection| connection.hgetall(store.message_totals_key(account.id)) }

    entries.each_with_object({}) do |(field, value), result|
      match = field.match(/\AGROUP::INBOX::(\d+)\z/)
      result[match[1].to_i] = value.to_i if match
    end
  end

  def group_contact_ids
    @group_contact_ids ||= Conversation.group_contact_ids(account).pluck(:id).to_set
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
