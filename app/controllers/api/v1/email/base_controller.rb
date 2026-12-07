# Personal Outlook mailbox API. Every action derives the mailbox from
# current_user.personal_outlook_connection: no route takes a user id or an address,
# so admins, super admins and impersonation sessions cannot reach another mailbox.
class Api::V1::Email::BaseController < Api::BaseController
  before_action :reject_token_and_impersonation_access

  # Later handlers win: the generic Graph error must come before its subclasses.
  rescue_from OutlookMail::GraphClient::Error, OutlookMail::TokenService::RefreshFailed, with: :render_graph_error
  rescue_from ActiveRecord::RecordNotFound, OutlookMail::GraphClient::NotFound, with: :render_not_found
  rescue_from OutlookMail::GraphClient::Throttled, with: :render_throttled
  rescue_from OutlookMail::TokenService::ConnectionExpired, with: :render_connection_expired
  rescue_from ActionController::BadRequest, with: :render_bad_request

  private

  def connection
    @connection ||= current_user.personal_outlook_connection || raise(ActiveRecord::RecordNotFound)
  end

  def graph
    @graph ||= OutlookMail::GraphClient.new(connection)
  end

  # The mailbox is reachable only from the user's own dashboard session: never through
  # API access tokens nor through a super admin impersonation token.
  def reject_token_and_impersonation_access
    return render_not_found if authenticate_by_access_token? || !current_user.is_a?(User)

    entry = current_user.tokens&.dig(@token&.client)
    render_not_found if entry.respond_to?(:with_indifferent_access) && entry.with_indifferent_access[:impersonation]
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

  def render_graph_error(_error = nil)
    render json: { error: 'graph_error' }, status: :bad_gateway
  end

  def render_bad_request(_error = nil)
    render json: { error: 'bad_request' }, status: :bad_request
  end

  def render_invalid(field)
    render json: { error: 'invalid', field: field }, status: :unprocessable_content
  end
end
