class Api::V1::MicrosoftTeams::SyncsController < Api::V1::MicrosoftTeams::BaseController
  MANUAL_SYNC_KEY = 'MICROSOFT_TEAMS::MANUAL_SYNC::%<user_id>d'.freeze
  MANUAL_SYNC_INTERVAL = 30

  def create
    raise ::MicrosoftTeams::TokenService::ConnectionExpired if connection.expired?
    unless Redis::Alfred.set(format(MANUAL_SYNC_KEY, user_id: current_user.id), '1', nx: true, ex: MANUAL_SYNC_INTERVAL)
      raise OutlookMail::GraphClient::Throttled.new(429, MANUAL_SYNC_INTERVAL)
    end

    ::MicrosoftTeams::SyncConnectionJob.perform_later(connection.id)
    head :accepted
  end
end
