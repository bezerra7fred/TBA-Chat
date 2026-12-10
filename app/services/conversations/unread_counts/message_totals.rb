module Conversations::UnreadCounts::MessageTotals
  UNREAD_MESSAGE_CONDITION = '(conversations.agent_last_seen_at IS NULL OR messages.created_at > conversations.agent_last_seen_at)'.freeze

  module_function

  def for_conversations(account_id:, conversation_ids:)
    ids = Array(conversation_ids).compact_blank
    return {} if ids.blank?

    Message.incoming.reorder(nil)
           .where(account_id: account_id, conversation_id: ids)
           .joins(:conversation)
           .where(UNREAD_MESSAGE_CONDITION)
           .group(:conversation_id)
           .count
  end

  def for_conversation(conversation)
    Message.incoming.reorder(nil)
           .where(account_id: conversation.account_id, conversation_id: conversation.id)
           .joins(:conversation)
           .where(UNREAD_MESSAGE_CONDITION)
           .count
  end

  # Filters in the database instead of loading every conversation id into Ruby: folder and
  # built-in counts run on the sidebar path, where an account can have millions of rows.
  def for_relation(account_id:, conversation_relation:)
    Message.incoming.reorder(nil)
           .where(account_id: account_id)
           .joins(:conversation)
           .where(UNREAD_MESSAGE_CONDITION)
           .where(conversation_id: conversation_relation.select(:id).unscope(:order))
           .count
  end

  def account_total(account_id)
    Message.incoming.reorder(nil)
           .where(account_id: account_id)
           .joins(:conversation)
           .where(conversations: { status: Conversation.statuses[:open] })
           .where(UNREAD_MESSAGE_CONDITION)
           .count
  end

  # Groups are counted per inbox so a restricted agent only sees the groups of
  # the inboxes they can access. One query returns every inbox that has unread
  # group messages, which the detector compares with the GROUP::INBOX fields.
  def group_totals_by_inbox(account_id:, group_contact_ids:)
    Message.incoming.reorder(nil)
           .where(account_id: account_id)
           .joins(:conversation)
           .where(UNREAD_MESSAGE_CONDITION)
           .where(conversations: {
                    status: Conversation.statuses[:open],
                    contact_id: group_contact_ids
                  })
           .group('conversations.inbox_id')
           .count
  end
end
