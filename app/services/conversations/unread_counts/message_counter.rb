# rubocop:disable Metrics/ParameterLists
class Conversations::UnreadCounts::MessageCounter
  extend ::Conversations::UnreadCounts::MessageCountStoreKeys

  # Sidebar fetches repeat while the snapshot is not ready. A short NX throttle
  # makes the burst enqueue one build job instead of one per request.
  BUILD_REQUEST_THROTTLE_TTL = 45.seconds.to_i
  private_constant :BUILD_REQUEST_THROTTLE_TTL

  attr_reader :account, :user, :permission_mode, :visible_inbox_ids, :visible_team_ids, :sidebar_label_ids, :filtered_counts

  def initialize(account:, user:, permission_mode:, visible_inbox_ids:, visible_team_ids:, sidebar_label_ids:, filtered_counts:)
    @account = account
    @user = user
    @permission_mode = permission_mode
    @visible_inbox_ids = visible_inbox_ids
    @visible_team_ids = visible_team_ids
    @sidebar_label_ids = sidebar_label_ids
    @filtered_counts = filtered_counts
  end

  def perform
    return nil if permission_mode == :none

    unless store.ready?(account.id)
      enqueue_build
      return nil
    end

    inboxes = grouped_counts(visible_inbox_ids.index_with { |inbox_id| inbox_fields_for_mode(inbox_id) })

    {
      all: inboxes.values.sum,
      inboxes: inboxes,
      labels: label_counts,
      teams: team_counts,
      groups: groups_count
    }.merge(filtered_message_counts)
  end

  private

  def enqueue_build
    return unless acquire_build_request?

    ::Conversations::UnreadCounts::MessageBuildJob.perform_later(account.id)
  end

  def acquire_build_request?
    Redis::Alfred.set(
      store.message_build_request_key(account.id),
      1,
      nx: true,
      ex: BUILD_REQUEST_THROTTLE_TTL
    )
  end

  # Groups stay scoped to the inboxes the user can see, like every other badge:
  # a group conversation in an invisible inbox never enters this number. With no
  # computed field for those inboxes the contract stays null and the badge hides.
  def groups_count
    fields = visible_inbox_ids.map { |inbox_id| self.class.message_group_inbox_field(inbox_id) }
    return nil if fields.blank?

    values = store.totals(account_id: account.id, fields: fields).values.compact
    return nil if values.empty?

    values.sum(&:to_i)
  end

  def label_counts
    fields_by_id = Hash.new { |hash, key| hash[key] = [] }
    sidebar_label_ids.each do |label_id|
      visible_inbox_ids.each do |inbox_id|
        fields_by_id[label_id].concat(label_inbox_fields_for_mode(label_id, inbox_id))
      end
    end

    grouped_counts(fields_by_id)
  end

  def team_counts
    fields_by_id = Hash.new { |hash, key| hash[key] = [] }
    visible_team_ids.each do |team_id|
      visible_inbox_ids.each do |inbox_id|
        fields_by_id[team_id].concat(team_inbox_fields_for_mode(team_id, inbox_id))
      end
    end

    grouped_counts(fields_by_id)
  end

  def grouped_counts(fields_by_id)
    all_fields = fields_by_id.values.flatten.uniq
    totals = store.totals(account_id: account.id, fields: all_fields).transform_values(&:to_i)

    fields_by_id.each_with_object({}) do |(id, fields), result|
      count = fields.sum { |field| totals[field].to_i }
      result[id.to_s] = count if count.positive?
    end
  end

  def filtered_message_counts
    keys = %i[mentions_messages_count participating_messages_count unattended_messages_count]
    return {} unless keys.any? { |key| filtered_counts.key?(key) } || filtered_counts.key?(:folder_messages)

    {
      mentions: filtered_counts[:mentions_messages_count],
      participating: filtered_counts[:participating_messages_count],
      unattended: filtered_counts[:unattended_messages_count],
      folders: filtered_counts[:folder_messages] || {}
    }.compact
  end

  def inbox_fields_for_mode(inbox_id)
    case permission_mode
    when :base
      [self.class.message_inbox_field(inbox_id)]
    when :unassigned_and_mine
      [
        self.class.message_inbox_unassigned_field(inbox_id),
        self.class.message_inbox_assignee_field(inbox_id, user.id)
      ]
    when :mine
      [self.class.message_inbox_assignee_field(inbox_id, user.id)]
    end
  end

  def label_inbox_fields_for_mode(label_id, inbox_id)
    case permission_mode
    when :base
      [self.class.message_label_inbox_field(label_id, inbox_id)]
    when :unassigned_and_mine
      [
        self.class.message_label_inbox_unassigned_field(label_id, inbox_id),
        self.class.message_label_inbox_assignee_field(label_id, inbox_id, user.id)
      ]
    when :mine
      [self.class.message_label_inbox_assignee_field(label_id, inbox_id, user.id)]
    end
  end

  def team_inbox_fields_for_mode(team_id, inbox_id)
    case permission_mode
    when :base
      [self.class.message_team_inbox_field(team_id, inbox_id)]
    when :unassigned_and_mine
      [
        self.class.message_team_inbox_unassigned_field(team_id, inbox_id),
        self.class.message_team_inbox_assignee_field(team_id, inbox_id, user.id)
      ]
    when :mine
      [self.class.message_team_inbox_assignee_field(team_id, inbox_id, user.id)]
    end
  end

  def store
    ::Conversations::UnreadCounts::MessageCountStore
  end
end
# rubocop:enable Metrics/ParameterLists
