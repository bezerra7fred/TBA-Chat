# Personal Microsoft Teams chats API. Every action derives the data from
# current_user.personal_teams_connection and current_user.teams_chats: no route
# takes a user id, an account or a Graph id, so admins, super admins and
# impersonation sessions cannot reach another user's chats. Paths carry only
# local ids, never Teams chat ids.
class Api::V1::MicrosoftTeams::BaseController < Api::BaseController
  before_action :reject_token_and_impersonation_access
  before_action :reject_non_numeric_chat_id

  # Later handlers win: the generic Graph error must come before its subclasses.
  rescue_from OutlookMail::GraphClient::Error, ::MicrosoftTeams::TokenService::RefreshFailed, with: :render_graph_error
  rescue_from ActiveRecord::RecordNotFound, OutlookMail::GraphClient::NotFound, with: :render_not_found
  rescue_from OutlookMail::GraphClient::Throttled, with: :render_throttled
  rescue_from ::MicrosoftTeams::TokenService::ConnectionExpired, with: :render_connection_expired
  rescue_from ActionController::BadRequest, with: :render_bad_request

  private

  def connection
    @connection ||= current_user.personal_teams_connection || raise(ActiveRecord::RecordNotFound)
  end

  def graph
    @graph ||= ::MicrosoftTeams::GraphClient.new(connection)
  end

  def chat
    @chat ||= current_user.teams_chats.find(params[:chat_id] || params[:id])
  end

  # Reachable only from the user's own dashboard session: never through API
  # access tokens nor through a super admin impersonation token.
  def reject_token_and_impersonation_access
    return render_not_found if authenticate_by_access_token? || !current_user.is_a?(User)

    entry = current_user.tokens&.dig(@token&.client)
    render_not_found if entry.respond_to?(:with_indifferent_access) && entry.with_indifferent_access[:impersonation]
  end

  # The router decodes ids, so /chats/1%2Fx and /chats/1%2Ex arrive as "1/x" and "1.x", which find casts
  # to chat 1 while the rate limits see another path. Only plain local ids reach a chat, before any Graph call.
  def reject_non_numeric_chat_id
    chat_id = params[:chat_id] || params[:id]
    render_not_found if chat_id && !chat_id.to_s.match?(/\A\d+\z/)
  end

  def render_not_found(_error = nil)
    render json: { error: 'not_found' }, status: :not_found
  end

  def render_throttled(error)
    response.headers['Retry-After'] = error.retry_after.to_s
    render json: { error: 'throttled', retry_after: error.retry_after }, status: :too_many_requests
  end

  def render_connection_expired(_error = nil)
    render json: { error: 'connection_expired' }, status: :conflict
  end

  # A slow Graph answer is a clear timeout; 401/403 mean the consent no longer covers the call.
  def render_graph_error(error = nil)
    status = error.respond_to?(:status) ? error.status : nil
    return render(json: { error: 'graph_timeout' }, status: :gateway_timeout) if error.respond_to?(:code) && error.code == 'timeout'
    return render(json: { error: 'permission' }, status: :forbidden) if [401, 403].include?(status)

    render json: { error: 'graph_error' }, status: :bad_gateway
  end

  def render_bad_request(_error = nil)
    render json: { error: 'bad_request' }, status: :bad_request
  end

  def render_invalid(field)
    render json: { error: 'invalid', field: field }, status: :unprocessable_content
  end
end
