# Chat list from the local metadata (no Graph call) and the local read marker.
# Marking a chat as read never reaches Teams.
class Api::V1::MicrosoftTeams::ChatsController < Api::V1::MicrosoftTeams::BaseController
  LIST_LIMIT = 50

  def index
    current = current_user.personal_teams_connection
    return render(json: { connection: { connected: false }, chats: [] }) unless current

    chats = current_user.teams_chats.newest_first.limit(LIST_LIMIT)
    render json: { connection: current.as_status_json, chats: chats.map { |item| item.as_list_json(current.ms_user_id) } }
  end

  def read
    connection
    chat.update!(local_read_at: [chat.last_message_at, Time.current].compact.max)
    render json: chat.as_list_json(connection.ms_user_id)
  end
end
