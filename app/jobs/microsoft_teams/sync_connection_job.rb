# Syncs the chat list of one Teams connection. A per-connection lock prevents
# overlapping runs; throttling and failures back off with jitter instead of
# retrying hot. Logs carry only ids, counters, status and duration.
class MicrosoftTeams::SyncConnectionJob < MutexApplicationJob
  queue_as :low

  LOCK_KEY = 'MICROSOFT_TEAMS::SYNC::%<id>d'.freeze
  LOCK_TTL = 5.minutes
  BACKOFF_KEY = 'MICROSOFT_TEAMS::SYNC_BACKOFF::%<id>d'.freeze
  ERROR_BACKOFF = 5.minutes

  def self.backing_off?(connection_id)
    Redis::Alfred.exists?(format(BACKOFF_KEY, id: connection_id))
  end

  def self.back_off!(connection_id, seconds)
    Redis::Alfred.set(format(BACKOFF_KEY, id: connection_id), '1', ex: seconds.to_i)
  end

  def perform(connection_id)
    connection = PersonalTeamsConnection.find_by(id: connection_id)
    return if connection.nil? || connection.expired?

    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    with_lock(format(LOCK_KEY, id: connection_id), LOCK_TTL) do
      result = MicrosoftTeams::SyncService.new(connection).perform
      log(connection_id, 'ok', started, result.to_h)
    end
  rescue LockAcquisitionError
    nil # another run is in progress for this connection
  rescue OutlookMail::GraphClient::Throttled => e
    handle_throttled(connection_id, e, started)
  rescue MicrosoftTeams::TokenService::ConnectionExpired
    log(connection_id, 'expired', started)
  rescue OutlookMail::GraphClient::Error, MicrosoftTeams::TokenService::RefreshFailed => e
    handle_failure(connection, e, started)
  end

  private

  # Honours Retry-After plus jitter so many connections do not retry in lockstep.
  def handle_throttled(connection_id, error, started)
    wait = error.retry_after + rand(1..15)
    self.class.back_off!(connection_id, wait)
    log(connection_id, 'throttled', started, retry_after: wait)
  end

  def handle_failure(connection, error, started)
    connection.mark_error!(error.is_a?(OutlookMail::GraphClient::Error) ? "graph_#{error.status}" : 'refresh_failed')
    self.class.back_off!(connection.id, ERROR_BACKOFF + rand(1..30))
    log(connection.id, 'error', started)
  end

  def log(connection_id, status, started, counters = {})
    duration = started ? ((Process.clock_gettime(Process::CLOCK_MONOTONIC) - started) * 1000).round : 0
    Rails.logger.info("[MicrosoftTeams::Sync] connection=#{connection_id} status=#{status} duration_ms=#{duration} " \
                      "#{counters.map { |key, value| "#{key}=#{value}" }.join(' ')}".strip)
  end
end
