module Conversations::UnreadCounts::ConversationScopeFields
  module_function

  # row: [id, inbox_id, assignee_id, assignee_agent_bot_id, team_id, cached_label_list, contact_id]
  def for_row(row:, label_ids_by_title:, group_contact_ids: [])
    _id, inbox_id, assignee_id, agent_bot_id, team_id, label_list, contact_id = row

    ::Conversations::UnreadCounts::MessageScopeFields.new(
      inbox_id: inbox_id,
      label_ids: label_ids(label_list, label_ids_by_title),
      assignee_id: assignee_id,
      agent_bot_id: agent_bot_id,
      team_id: team_id,
      group: group_contact_ids.present? && group_contact_ids.include?(contact_id)
    ).perform
  end

  def label_ids(label_list, label_ids_by_title)
    titles = label_list.to_s.split(',').map(&:strip).compact_blank
    label_ids_by_title.values_at(*titles).compact
  end
end
