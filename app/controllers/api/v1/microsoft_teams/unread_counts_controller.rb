# Polled by the sidebar badge. Answers without a connection so the badge can
# poll safely; counts chats whose last message is newer than both read markers.
class Api::V1::MicrosoftTeams::UnreadCountsController < Api::V1::MicrosoftTeams::BaseController
  def show
    current = current_user.personal_teams_connection
    return render json: { connected: false, unread_count: 0 } unless current

    render json: { connected: true, status: current.status, unread_count: current_user.teams_chats.unread.count }
  end
end
