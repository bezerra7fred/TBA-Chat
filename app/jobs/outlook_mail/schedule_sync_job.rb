# Every minute: enqueue one sync per connection that is due and not backing off.
class OutlookMail::ScheduleSyncJob < ApplicationJob
  queue_as :scheduled_jobs

  def perform
    PersonalOutlookConnection.due_for_sync.select(:id).find_each do |connection|
      next if OutlookMail::SyncConnectionJob.backing_off?(connection.id)

      OutlookMail::SyncConnectionJob.perform_later(connection.id)
    end
  end
end
