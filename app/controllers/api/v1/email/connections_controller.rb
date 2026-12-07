class Api::V1::Email::ConnectionsController < Api::V1::Email::BaseController
  rescue_from OutlookMail::OauthService::NotConfigured, with: :render_not_configured

  def show
    current = current_user.personal_outlook_connection
    payload = current ? current.as_status_json : { connected: false }
    render json: payload.merge(configured: OutlookMail::OauthService.configured?)
  end

  def authorize
    result = OutlookMail::OauthService.new.authorization_for(current_user)
    cookies.encrypted[OutlookMail::OauthService::NONCE_COOKIE] = {
      value: result[:nonce], expires: OutlookMail::OauthService::STATE_TTL.from_now, httponly: true,
      same_site: :lax, secure: request.ssl? || Rails.env.production?, path: OutlookMail::OauthService::CALLBACK_PATH
    }
    render json: { url: result[:url] }
  end

  # Disconnect removes the tokens and the whole local cache of the mailbox.
  def destroy
    PersonalOutlookConnection.transaction do
      current_user.personal_outlook_connection&.destroy!
      current_user.outlook_mail_items.delete_all
      current_user.outlook_sync_states.delete_all
    end
    head :no_content
  end

  private

  def render_not_configured(_error = nil)
    render json: { error: 'not_configured' }, status: :service_unavailable
  end
end
