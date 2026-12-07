require 'rails_helper'

RSpec.describe MicrosoftTeams::ScheduleSyncJob do
  it 'enqueues due connections that are not backing off' do
    due = create(:personal_teams_connection, last_sync_at: 5.minutes.ago)
    create(:personal_teams_connection, last_sync_at: 10.seconds.ago)
    create(:personal_teams_connection, status: :expired)
    backing_off = create(:personal_teams_connection)
    MicrosoftTeams::SyncConnectionJob.back_off!(backing_off.id, 60)

    expect { described_class.perform_now }.to have_enqueued_job(MicrosoftTeams::SyncConnectionJob).with(due.id).exactly(:once)
    expect(MicrosoftTeams::SyncConnectionJob).not_to have_been_enqueued.with(backing_off.id)
  end
end
