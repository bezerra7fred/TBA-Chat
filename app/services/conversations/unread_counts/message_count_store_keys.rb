module Conversations::UnreadCounts::MessageCountStoreKeys
  def message_totals_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_TOTALS, account_id: account_id)
  end

  def message_conversations_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_CONVERSATIONS, account_id: account_id)
  end

  def message_dirty_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_DIRTY, account_id: account_id)
  end

  def message_ready_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_READY, account_id: account_id)
  end

  def message_build_lock_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_BUILD_LOCK, account_id: account_id)
  end

  def message_build_totals_key(account_id, token)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_BUILD_TOTALS, account_id: account_id, token: token)
  end

  def message_build_conversations_key(account_id, token)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_BUILD_CONVERSATIONS, account_id: account_id, token: token)
  end

  def message_build_request_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_BUILD_REQUEST, account_id: account_id)
  end

  def message_green_streak_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_GREEN_STREAK, account_id: account_id)
  end

  def message_failure_streak_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_FAILURE_STREAK, account_id: account_id)
  end

  def message_audit_cursor_key(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_AUDIT_CURSOR, account_id: account_id)
  end

  def message_account_prefix(account_id)
    format(Redis::Alfred::UNREAD_MESSAGES_V3_ACCOUNT_PREFIX, account_id: account_id)
  end

  def message_inbox_field(inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_INBOX, inbox_id: inbox_id)
  end

  def message_label_inbox_field(label_id, inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_LABEL_INBOX, label_id: label_id, inbox_id: inbox_id)
  end

  def message_team_inbox_field(team_id, inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_TEAM_INBOX, team_id: team_id, inbox_id: inbox_id)
  end

  def message_inbox_unassigned_field(inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_INBOX_UNASSIGNED, inbox_id: inbox_id)
  end

  def message_inbox_assignee_field(inbox_id, user_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_INBOX_ASSIGNEE, inbox_id: inbox_id, user_id: user_id)
  end

  def message_label_inbox_unassigned_field(label_id, inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_LABEL_INBOX_UNASSIGNED, label_id: label_id, inbox_id: inbox_id)
  end

  def message_label_inbox_assignee_field(label_id, inbox_id, user_id)
    format(
      Redis::Alfred::UNREAD_MESSAGES_FIELD_LABEL_INBOX_ASSIGNEE,
      label_id: label_id,
      inbox_id: inbox_id,
      user_id: user_id
    )
  end

  def message_team_inbox_unassigned_field(team_id, inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_TEAM_INBOX_UNASSIGNED, team_id: team_id, inbox_id: inbox_id)
  end

  def message_team_inbox_assignee_field(team_id, inbox_id, user_id)
    format(
      Redis::Alfred::UNREAD_MESSAGES_FIELD_TEAM_INBOX_ASSIGNEE,
      team_id: team_id,
      inbox_id: inbox_id,
      user_id: user_id
    )
  end

  def message_group_inbox_field(inbox_id)
    format(Redis::Alfred::UNREAD_MESSAGES_FIELD_GROUP_INBOX, inbox_id: inbox_id)
  end
end
