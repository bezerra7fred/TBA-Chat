# OAuth callback of the personal Teams chats (Microsoft Graph). The signed state
# must match the encrypted nonce cookie of the browser that started the flow and
# is burned on first use. Nothing from the request (code, state, tokens) is logged.
class Microsoft::TeamsCallbacksController < ApplicationController
  def show
    service = MicrosoftTeams::OauthService.new
    user, verifier = service.consume_state!(params[:state], take_nonce_cookie)
    return redirect_to(teams_url(user, 'denied')) if authorization_denied?

    connection = service.connect!(user, params[:code], verifier)
    MicrosoftTeams::SyncConnectionJob.perform_later(connection.id)
    redirect_to teams_url(user, 'connected')
  rescue MicrosoftTeams::OauthService::InvalidState
    redirect_to "#{frontend_url}/app"
  rescue MicrosoftTeams::OauthService::Error, OutlookMail::GraphClient::Error, OAuth2::Error,
         ActiveRecord::RecordInvalid, Redis::SecureStorage::EncryptionNotConfigured => e
    Rails.logger.warn("[MicrosoftTeams::OAuth] callback failed: #{e.class.name}")
    redirect_to teams_url(user, 'failed')
  end

  private

  def authorization_denied?
    params[:error].present? || params[:code].blank?
  end

  def take_nonce_cookie
    nonce = cookies.encrypted[MicrosoftTeams::OauthService::NONCE_COOKIE]
    cookies.delete(MicrosoftTeams::OauthService::NONCE_COOKIE, path: MicrosoftTeams::OauthService::CALLBACK_PATH)
    nonce
  end

  def teams_url(user, result)
    account_id = user&.account_users&.order(active_at: :desc)&.pick(:account_id)
    return "#{frontend_url}/app" unless account_id

    "#{frontend_url}/app/accounts/#{account_id}/teams?teams=#{result}"
  end

  def frontend_url
    ENV.fetch('FRONTEND_URL', nil).presence || request.base_url
  end
end
