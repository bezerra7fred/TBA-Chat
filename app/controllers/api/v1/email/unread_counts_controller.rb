# Polled by the sidebar badge. Answers without a connection so the badge can poll
# safely; the count is the Inbox unread counter reported by Graph.
class Api::V1::Email::UnreadCountsController < Api::V1::Email::BaseController
  def show
    current = current_user.personal_outlook_connection
    return render json: { connected: false, unread_count: 0 } unless current

    state = current_user.outlook_sync_states.find_by(folder: OutlookMail::Folders::BADGE)
    render json: { connected: true, status: current.status, unread_count: state&.unread_count.to_i }
  end
end
