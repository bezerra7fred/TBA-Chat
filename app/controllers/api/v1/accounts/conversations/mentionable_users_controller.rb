# The only source of who may be mentioned in a conversation. The composer must
# not build this list from the whole account: agents without access never
# appear, and the same rule is applied when the message is sent.
class Api::V1::Accounts::Conversations::MentionableUsersController < Api::V1::Accounts::BaseController
  before_action :conversation

  def index
    authorize @conversation, :show?

    render json: { users: mentionable_users.map { |user| user_payload(user) }, contacts: contact_participants }
  end

  private

  def conversation
    @conversation ||= Current.account.conversations.find_by!(display_id: params[:id])
  end

  def mentionable_users
    inbox = @conversation.inbox
    users = inbox.members.to_a + @conversation.account.administrators.to_a
    users.uniq.reject { |user| user.id == Current.user&.id }
  end

  def user_payload(user)
    {
      id: user.id,
      name: user.available_name,
      email: user.email,
      avatar_url: user.avatar_url,
      thumbnail: user.avatar_url,
      availability: user.availability_status,
      availability_status: user.availability_status,
      role: user.account_users.find_by(account_id: Current.account.id)&.role
    }
  end

  # Group participants are contacts, never agents. They come from this
  # conversation only, so a participant of another group or account can never
  # leak into the picker.
  def contact_participants
    Messages::GroupParticipantDirectory.new(conversation: @conversation).contacts
  end
end
