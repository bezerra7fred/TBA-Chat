# OAuth callback of the personal Outlook mailbox (Microsoft Graph). The signed state
# must match the encrypted nonce cookie of the browser that started the flow and is
# burned on first use. Nothing from the request (code, state, tokens) is logged.
class Microsoft::OutlookCallbacksController < ApplicationController
  def show
    service = OutlookMail::OauthService.new
    user, verifier = service.consume_state!(params[:state], take_nonce_cookie)
    return redirect_to(email_url(user, 'denied')) if authorization_denied?

    connection = service.connect!(user, params[:code], verifier)
    OutlookMail::SyncConnectionJob.perform_later(connection.id)
    redirect_to email_url(user, 'connected')
  rescue OutlookMail::OauthService::InvalidState
    redirect_to "#{frontend_url}/app"
  rescue OutlookMail::OauthService::Error, OutlookMail::GraphClient::Error, OAuth2::Error,
         ActiveRecord::RecordInvalid, Redis::SecureStorage::EncryptionNotConfigured => e
    Rails.logger.warn("[OutlookMail::OAuth] callback failed: #{e.class.name}")
    redirect_to email_url(user, 'failed')
  end

  private

  def authorization_denied?
    params[:error].present? || params[:code].blank?
  end

  def take_nonce_cookie
    nonce = cookies.encrypted[OutlookMail::OauthService::NONCE_COOKIE]
    cookies.delete(OutlookMail::OauthService::NONCE_COOKIE, path: OutlookMail::OauthService::CALLBACK_PATH)
    nonce
  end

  def email_url(user, result)
    account_id = user&.account_users&.order(active_at: :desc)&.pick(:account_id)
    return "#{frontend_url}/app" unless account_id

    "#{frontend_url}/app/accounts/#{account_id}/email?outlook=#{result}"
  end

  def frontend_url
    ENV.fetch('FRONTEND_URL', nil).presence || request.base_url
  end
end
