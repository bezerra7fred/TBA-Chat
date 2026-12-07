# Hands out a valid Graph access token for one Teams connection, refreshing it
# with the Teams scopes under a per-connection Redis lock, so concurrent
# requests and jobs never refresh twice. invalid_grant and consent errors
# expire the connection; the Outlook connection is never touched.
class MicrosoftTeams::TokenService
  LOCK_KEY = 'MICROSOFT_TEAMS::TOKEN_REFRESH::%<id>d'.freeze
  LOCK_TTL = 30
  LOCK_WAIT = 10

  class ConnectionExpired < StandardError; end
  class RefreshFailed < StandardError; end

  def initialize(connection)
    @connection = connection
  end

  def access_token(force_refresh: false)
    raise ConnectionExpired if @connection.expired?
    return @connection.access_token if !force_refresh && @connection.access_token_fresh?

    stale_token = @connection.access_token
    with_refresh_lock do
      @connection.reload
      raise ConnectionExpired if @connection.expired?

      refresh! unless refreshed_by_another_worker?(stale_token, force_refresh)
    end
    @connection.access_token
  end

  private

  def refreshed_by_another_worker?(stale_token, force_refresh)
    @connection.access_token_fresh? && (!force_refresh || @connection.access_token != stale_token)
  end

  def refresh!
    token = MicrosoftTeams::OauthService.client.get_token(
      grant_type: 'refresh_token', refresh_token: @connection.refresh_token, scope: MicrosoftTeams::OauthService::SCOPES.join(' ')
    )
    @connection.update!(
      access_token: token.token,
      refresh_token: token.refresh_token.presence || @connection.refresh_token,
      access_token_expires_at: token.expires_at ? Time.zone.at(token.expires_at) : 1.hour.from_now,
      status: :connected
    )
  rescue OAuth2::Error => e
    handle_refresh_error(e)
  end

  def handle_refresh_error(error)
    code = error.code.to_s
    if MicrosoftTeams::OauthService::EXPIRED_ERROR_CODES.include?(code)
      @connection.mark_expired!(code)
      raise ConnectionExpired
    end

    @connection.mark_error!('refresh_failed')
    raise RefreshFailed, "token refresh failed (#{error.response&.status})"
  end

  def with_refresh_lock
    key = format(LOCK_KEY, id: @connection.id)
    owner = SecureRandom.hex(16)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + LOCK_WAIT
    until Redis::Alfred.set(key, owner, nx: true, ex: LOCK_TTL)
      raise RefreshFailed, 'token refresh lock timeout' if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline

      sleep 0.2
    end

    begin
      yield
    ensure
      Redis::Alfred.delete_if_equals(key, owner)
    end
  end
end
