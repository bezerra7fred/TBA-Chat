# One personal Teams chat (one-on-one or group) of a user. Only metadata and an
# encrypted preview of the last message live here; bodies are read live from
# Graph. Nothing of it belongs to an account: no conversation, contact, inbox,
# search index, report, webhook or account event is ever created from it.
class TeamsChat < ApplicationRecord
  CHAT_TYPES = %w[oneOnOne group].freeze
  MAX_MEMBERS = 50

  belongs_to :user
  has_many :outgoing_messages, class_name: 'TeamsOutgoingMessage', dependent: :delete_all

  encrypts :topic
  encrypts :members
  encrypts :last_message_preview

  validates :graph_id, presence: true, uniqueness: { scope: :user_id }
  validates :chat_type, inclusion: { in: CHAT_TYPES }

  scope :newest_first, -> { order(Arel.sql('last_message_at DESC NULLS LAST'), id: :desc) }
  # GREATEST ignores NULLs, so a chat never read anywhere counts as unread.
  scope :unread, lambda {
    where(last_message_from_me: false).where.not(last_message_at: nil)
                                      .where("last_message_at > COALESCE(GREATEST(viewpoint_read_at, local_read_at), '-infinity')")
  }

  def unread?
    return false if last_message_at.nil? || last_message_from_me

    read_at = [viewpoint_read_at, local_read_at].compact.max
    read_at.nil? || last_message_at > read_at
  end

  # [{ 'id' => Entra user id, 'name' => display name }]
  def member_list
    list = JSON.parse(members.presence || '[]')
    list.is_a?(Array) ? list : []
  rescue JSON::ParserError
    []
  end

  def member_list=(list)
    self.members = Array(list).first(MAX_MEMBERS).to_json
  end

  def title(ms_user_id)
    return topic if topic.present?

    others = member_list.reject { |member| member['id'].present? && member['id'] == ms_user_id }
    others.filter_map { |member| member['name'].presence }.join(', ')
  end

  def as_list_json(ms_user_id)
    {
      id: id,
      chat_type: chat_type,
      title: title(ms_user_id),
      members: member_list.filter_map { |member| member['name'].presence },
      last_message_preview: last_message_preview,
      last_message_at: last_message_at,
      last_message_from_me: last_message_from_me,
      unread: unread?
    }
  end
end
