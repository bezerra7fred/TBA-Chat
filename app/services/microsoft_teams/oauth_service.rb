# Authorization Code + PKCE flow of the personal Teams chats (Microsoft Graph,
# delegated scopes). Same Azure app and tenant as the Outlook mailbox, but its
# own consent, scopes, state, nonce cookie, callback and connection: the
# mailbox token is never widened. The state is signed, short-lived, bound to the
# browser through an encrypted cookie nonce and can be consumed only once.
class MicrosoftTeams::OauthService
  SCOPES = %w[
    https://graph.microsoft.com/Chat.Read
    https://graph.microsoft.com/ChatMessage.Send
    https://graph.microsoft.com/User.Read
    offline_access
  ].freeze
  STATE_TTL = 10.minutes
  STATE_PURPOSE = :microsoft_teams_oauth
  PENDING_KEY = 'MICROSOFT_TEAMS::OAUTH::%<nonce>s'.freeze
  NONCE_COOKIE = :microsoft_teams_oauth_nonce
  CALLBACK_PATH = '/microsoft/teams/callback'.freeze
  EXPIRED_ERROR_CODES = OutlookMail::OauthService::EXPIRED_ERROR_CODES

  class Error < StandardError; end
  class InvalidState < Error; end
  class NotConfigured < Error; end
  class TenantMismatch < Error; end

  class << self
    delegate :configured?, :tenant, to: OutlookMail::OauthService

    def client
      raise NotConfigured unless configured?

      OutlookMail::OauthService.client
    end

    def redirect_uri
      "#{ENV.fetch('FRONTEND_URL', nil).presence || 'http://localhost:3000'}#{CALLBACK_PATH}"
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

  # Exchanges the code and saves the connection. A reconnect replaces the tokens
  # and drops the local chat cache, since it may be another Microsoft account.
  def connect!(user, code, verifier)
    token = self.class.client.auth_code.get_token(code.to_s, redirect_uri: self.class.redirect_uri, code_verifier: verifier)
    tenant_id = token_tenant(token.token)
    raise TenantMismatch if tenant_mismatch?(tenant_id)

    save_connection!(user, token, tenant_id, me(token.token))
  end

  private

  def verified_state(state, cookie_nonce)
    data = state_verifier.verified(state.to_s, purpose: STATE_PURPOSE)
    raise InvalidState unless data.is_a?(Hash) && data['n'].is_a?(String) && cookie_nonce.is_a?(String)
    raise InvalidState unless ActiveSupport::SecurityUtils.secure_compare(data['n'], cookie_nonce)

    data
  end

  def save_connection!(user, token, tenant_id, profile)
    PersonalTeamsConnection.transaction do
      connection = user.personal_teams_connection || user.build_personal_teams_connection
      connection.update!(
        email: profile[:email], ms_user_id: profile[:id], access_token: token.token, refresh_token: token.refresh_token,
        access_token_expires_at: token.expires_at ? Time.zone.at(token.expires_at) : 1.hour.from_now,
        scope: token.params['scope'].to_s.first(1000), tenant_id: tenant_id, status: :connected,
        last_sync_at: nil, last_error_code: nil, last_error_at: nil
      )
      user.teams_outgoing_messages.delete_all
      user.teams_chats.delete_all
      connection
    end
  end

  def me(access_token)
    me = MicrosoftTeams::GraphClient.request_with_token(access_token, :get, '/me', query: { '$select' => 'id,mail,userPrincipalName' })
    email = me['mail'].presence || me['userPrincipalName'].presence
    raise Error, 'account address missing' if email.blank? || me['id'].blank?

    { id: me['id'], email: email }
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
