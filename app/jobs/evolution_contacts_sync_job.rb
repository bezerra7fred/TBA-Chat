# Runs Evolution::ContactsSyncService on the schedule in config/schedule.yml
# (EVOLUTION_CONTACTS_SYNC_CRON, every 15 minutes by default). A Redis lock
# keeps two runs from overlapping.
class EvolutionContactsSyncJob < ApplicationJob
  queue_as :scheduled_jobs

  LOCK_KEY = 'EVOLUTION_CONTACTS_SYNC_LOCK'.freeze
  LOCK_TTL = 30.minutes.to_i

  def perform
    return unless enabled?

    account = Account.find_by(id: ENV.fetch('EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID', 1))
    return unless account

    token = SecureRandom.uuid
    return unless Redis::Alfred.set(LOCK_KEY, token, nx: true, ex: LOCK_TTL)

    begin
      Evolution::ContactsSyncService.new(account: account).perform
    ensure
      Redis::Alfred.delete_if_equals(LOCK_KEY, token)
    end
  end

  private

  def enabled?
    ActiveModel::Type::Boolean.new.cast(ENV.fetch('EVOLUTION_CONTACTS_SYNC_ENABLED', 'true'))
  end
end
