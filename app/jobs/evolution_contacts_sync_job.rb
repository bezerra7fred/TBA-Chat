# Runs Evolution::ContactsSyncService on the schedule in config/schedule.yml
# (EVOLUTION_CONTACTS_SYNC_CRON, every 15 minutes by default). A Redis lock
# keeps two runs from overlapping.
class EvolutionContactsSyncJob < ApplicationJob
  queue_as :scheduled_jobs

  LOCK_KEY = 'EVOLUTION_CONTACTS_SYNC_LOCK'.freeze
  LOCK_TTL = 30.minutes.to_i

  def perform
    return unless enabled?

    account = configured_account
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

  # Off unless EVOLUTION_CONTACTS_SYNC_ENABLED is explicitly true.
  def enabled?
    ActiveModel::Type::Boolean.new.cast(ENV.fetch('EVOLUTION_CONTACTS_SYNC_ENABLED', 'false')) == true
  end

  # No default account: without EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID the job
  # does not run.
  def configured_account
    account_id = ENV.fetch('EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID', '').strip
    if account_id.blank?
      Rails.logger.error('[Evolution] contacts sync not run: EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID is not set')
      return
    end

    account = Account.find_by(id: account_id)
    Rails.logger.error("[Evolution] contacts sync not run: account #{account_id} not found") unless account
    account
  end
end
