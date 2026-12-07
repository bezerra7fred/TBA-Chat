# Authorization Code + PKCE flow of the personal Outlook mailbox (Microsoft Graph,
# delegated scopes). The state is signed, short-lived, bound to the browser through
# an encrypted cookie nonce and can be consumed only once.
class OutlookMail::OauthService
  SCOPES = %w[
    https://graph.microsoft.com/Mail.ReadWrite
    https://graph.microsoft.com/Mail.Send
    https://graph.microsoft.com/User.Read
    offline_access
  ].freeze
  STATE_TTL = 10.minutes
  STATE_PURPOSE = :outlook_mail_oauth
  PENDING_KEY = 'OUTLOOK_MAIL::OAUTH::%<nonce>s'.freeze
  NONCE_COOKIE = :outlook_mail_oauth_nonce
  CALLBACK_PATH = '/microsoft/outlook/callback'.freeze
  EXPIRED_ERROR_CODES = %w[invalid_grant interaction_required consent_required].freeze

  class Error < StandardError; end
  class InvalidState < Error; end
  class NotConfigured < Error; end
  class TenantMismatch < Error; end

  class << self
    def configured?
      app_id.present? && app_secret.present? && Chatwoot.encryption_configured?
    end

    def client
      raise NotConfigured unless configured?

      ::OAuth2::Client.new(app_id, app_secret,
                           site: 'https://login.microsoftonline.com',
                           authorize_url: "https://login.microsoftonline.com/#{tenant}/oauth2/v2.0/authorize",
                           token_url: "https://login.microsoftonline.com/#{tenant}/oauth2/v2.0/token")
    end

    def tenant
      GlobalConfigService.load('AZURE_TENANT_ID', nil).presence || 'common'
    end

    def redirect_uri
      "#{ENV.fetch('FRONTEND_URL', nil).presence || 'http://localhost:3000'}#{CALLBACK_PATH}"
    end

    private

    def app_id
      GlobalConfigService.load('AZURE_APP_ID', nil)
    end

    def app_secret
      GlobalConfigService.load('AZURE_APP_SECRET', nil)
    end
  end

  # Returns { url:, nonce: }. The caller stores the nonce in the browser cookie.
  def authorization_for(user)
    nonce = SecureRandom.urlsafe_base64(32)
    verifier = SecureRandom.urlsafe_base64(64)
    Redis::SecureStorage.set(pending_key(nonce), { user_id: user.id, verifier: verifier }, STATE_TTL)

    url = self.class.client.auth_code.authorize_url(
      redirect_uri: self.class.redirect_uri,
      scope: SCOPES.join(' '),
      state: state_verifier.generate({ 'n' => nonce, 'u' => user.id }, expires_in: STATE_TTL, purpose: STATE_PURPOSE),
      code_challenge: Base64.urlsafe_encode64(Digest::SHA256.digest(verifier), padding: false),
      code_challenge_method: 'S256',
      response_mode: 'query',
      prompt: 'select_account'
    )
    { url: url, nonce: nonce }
  end

  # Validates the state against the browser nonce and burns it. Returns [user, code_verifier].
  def consume_state!(state, cookie_nonce)
    data = verified_state(state, cookie_nonce)
    pending = take_pending(data['n'])
    raise InvalidState unless pending && pending['user_id'] == data['u']

    [User.find(data['u']), pending.fetch('verifier')]
  rescue ActiveSupport::MessageVerifier::InvalidSignature, ActiveRecord::RecordNotFound, KeyError
    raise InvalidState
  end

  # Exchanges the code and saves the connection (reconnect replaces tokens and the local cache).
  def connect!(user, code, verifier)
    token = self.class.client.auth_code.get_token(code.to_s, redirect_uri: self.class.redirect_uri, code_verifier: verifier)
    tenant_id = token_tenant(token.token)
    raise TenantMismatch if tenant_mismatch?(tenant_id)

    save_connection!(user, token, tenant_id, mailbox_address(token.token))
  end

  private

  def verified_state(state, cookie_nonce)
    data = state_verifier.verified(state.to_s, purpose: STATE_PURPOSE)
    raise InvalidState unless data.is_a?(Hash) && data['n'].is_a?(String) && cookie_nonce.is_a?(String)
    raise InvalidState unless ActiveSupport::SecurityUtils.secure_compare(data['n'], cookie_nonce)

    data
  end

  def save_connection!(user, token, tenant_id, email)
    PersonalOutlookConnection.transaction do
      connection = user.personal_outlook_connection || user.build_personal_outlook_connection
      connection.update!(
        email: email, access_token: token.token, refresh_token: token.refresh_token,
        access_token_expires_at: token.expires_at ? Time.zone.at(token.expires_at) : 1.hour.from_now,
        scope: token.params['scope'].to_s.first(1000), tenant_id: tenant_id, status: :connected,
        last_sync_at: nil, last_error_code: nil, last_error_at: nil
      )
      user.outlook_mail_items.delete_all
      user.outlook_sync_states.delete_all
      connection
    end
  end

  def mailbox_address(access_token)
    me = OutlookMail::GraphClient.request_with_token(access_token, :get, '/me', query: { '$select' => 'mail,userPrincipalName' })
    me['mail'].presence || me['userPrincipalName'].presence || raise(Error, 'mailbox address missing')
  end

  # Informational only: Graph access tokens of work accounts are JWTs carrying the tenant id.
  def token_tenant(access_token)
    JWT.decode(access_token, nil, false).first['tid']
  rescue JWT::DecodeError
    nil
  end

  def tenant_mismatch?(tenant_id)
    configured = self.class.tenant
    return false if tenant_id.blank? || %w[common organizations consumers].include?(configured)

    !ActiveSupport::SecurityUtils.secure_compare(tenant_id.to_s.downcase, configured.downcase)
  end

  def take_pending(nonce)
    key = pending_key(nonce)
    # SET NX makes the first callback the only owner of this state, even under a race.
    return unless Redis::Alfred.set("#{key}::USED", '1', nx: true, ex: STATE_TTL.to_i)

    raw = Redis::SecureStorage.get(key)
    Redis::SecureStorage.delete(key)
    raw && JSON.parse(raw)
  end

  def pending_key(nonce)
    format(PENDING_KEY, nonce: nonce)
  end

  def state_verifier
    Rails.application.message_verifier(STATE_PURPOSE)
  end
end
