class Api::V1::Email::FoldersController < Api::V1::Email::BaseController
  def index
    connection # 404 without a connection
    states = current_user.outlook_sync_states.index_by(&:folder)
    render json: {
      folders: OutlookMail::Folders::KEYS.map do |key|
        { key: key, unread_count: states[key]&.unread_count.to_i, last_sync_at: states[key]&.last_sync_at }
      end
    }
  end
end
