class Api::V1::MicrosoftTeams::ConnectionsController < Api::V1::MicrosoftTeams::BaseController
  rescue_from ::MicrosoftTeams::OauthService::NotConfigured, with: :render_not_configured

  def show
    current = current_user.personal_teams_connection
    payload = current ? current.as_status_json : { connected: false }
    render json: payload.merge(configured: ::MicrosoftTeams::OauthService.configured?)
  end

  def authorize
    result = ::MicrosoftTeams::OauthService.new.authorization_for(current_user)
    cookies.encrypted[::MicrosoftTeams::OauthService::NONCE_COOKIE] = {
      value: result[:nonce], expires: ::MicrosoftTeams::OauthService::STATE_TTL.from_now, httponly: true,
      same_site: :lax, secure: request.ssl? || Rails.env.production?, path: ::MicrosoftTeams::OauthService::CALLBACK_PATH
    }
    render json: { url: result[:url] }
  end

  # Disconnect removes the Teams tokens and every Teams row of the user, and nothing else.
  def destroy
    PersonalTeamsConnection.transaction do
      current_user.personal_teams_connection&.destroy!
      current_user.teams_outgoing_messages.delete_all
      current_user.teams_chats.delete_all
    end
    head :no_content
  end

  private

  def render_not_configured(_error = nil)
    render json: { error: 'not_configured' }, status: :service_unavailable
  end
end
