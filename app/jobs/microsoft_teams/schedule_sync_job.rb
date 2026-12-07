# Every minute: enqueue one chat list sync per Teams connection that is due and not backing off.
class MicrosoftTeams::ScheduleSyncJob < ApplicationJob
  queue_as :scheduled_jobs

  def perform
    PersonalTeamsConnection.due_for_sync.select(:id).find_each do |connection|
      next if MicrosoftTeams::SyncConnectionJob.backing_off?(connection.id)

      MicrosoftTeams::SyncConnectionJob.perform_later(connection.id)
    end
  end
end
