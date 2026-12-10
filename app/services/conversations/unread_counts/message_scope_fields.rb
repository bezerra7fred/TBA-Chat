class Conversations::UnreadCounts::MessageScopeFields
  extend ::Conversations::UnreadCounts::MessageCountStoreKeys

  attr_reader :inbox_id, :label_ids, :assignee_id, :agent_bot_id, :team_id, :group

  # rubocop:disable Metrics/ParameterLists
  def initialize(inbox_id:, label_ids: [], assignee_id: nil, agent_bot_id: nil, team_id: nil, group: false)
    @inbox_id = inbox_id
    @label_ids = Array(label_ids).compact_blank
    @assignee_id = assignee_id
    @agent_bot_id = agent_bot_id
    @team_id = team_id
    @group = group
  end
  # rubocop:enable Metrics/ParameterLists

  def perform
    fields = [self.class.message_inbox_field(inbox_id)]
    fields.concat(label_ids.map { |label_id| self.class.message_label_inbox_field(label_id, inbox_id) })
    fields << self.class.message_team_inbox_field(team_id, inbox_id) if team_id.present?
    fields.concat(assignment_fields)
    fields << self.class.message_group_inbox_field(inbox_id) if group
    fields.uniq
  end

  private

  def assignment_fields
    return [] if agent_bot_id.present?

    assignee_id.present? ? assignee_fields : unassigned_fields
  end

  def assignee_fields
    fields = [self.class.message_inbox_assignee_field(inbox_id, assignee_id)]
    fields.concat(
      label_ids.map { |label_id| self.class.message_label_inbox_assignee_field(label_id, inbox_id, assignee_id) }
    )
    fields << self.class.message_team_inbox_assignee_field(team_id, inbox_id, assignee_id) if team_id.present?
    fields
  end

  def unassigned_fields
    fields = [self.class.message_inbox_unassigned_field(inbox_id)]
    fields.concat(
      label_ids.map { |label_id| self.class.message_label_inbox_unassigned_field(label_id, inbox_id) }
    )
    fields << self.class.message_team_inbox_unassigned_field(team_id, inbox_id) if team_id.present?
    fields
  end
end
