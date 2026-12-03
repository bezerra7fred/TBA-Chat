# The only source of who may be mentioned in a conversation. The composer must
# not build this list from the whole account: agents without access never
# appear, and the same rule is applied when the message is sent.
class Api::V1::Accounts::Conversations::MentionableUsersController < Api::V1::Accounts::BaseController
  before_action :conversation

  def index
    authorize @conversation, :show?

    render json: mentionable_users.map do |user|
      {
        id: user.id,
        name: user.available_name,
        avatar_url: user.avatar_url,
        availability: user.availability_status
      }
    end
  end

  private

  def conversation
    @conversation ||= Current.account.conversations.find_by!(display_id: params[:conversation_id])
  end

  def mentionable_users
    inbox = @conversation.inbox
    users = inbox.members.to_a + @conversation.account.administrators.to_a
    users.uniq.reject { |user| user.id == Current.user&.id }
  end
end
