require 'rails_helper'

RSpec.describe OutlookMail::ScheduleSyncJob do
  it 'enqueues only due connections that are not backing off' do
    due = create(:personal_outlook_connection, last_sync_at: 2.minutes.ago)
    recent = create(:personal_outlook_connection, last_sync_at: 10.seconds.ago)
    expired = create(:personal_outlook_connection, status: :expired, last_sync_at: nil)
    backing_off = create(:personal_outlook_connection, last_sync_at: nil)
    OutlookMail::SyncConnectionJob.back_off!(backing_off.id, 60)

    expect { described_class.perform_now }.to have_enqueued_job(OutlookMail::SyncConnectionJob).with(due.id).exactly(:once)
    [recent, expired, backing_off].each do |skipped|
      expect(OutlookMail::SyncConnectionJob).not_to have_been_enqueued.with(skipped.id)
    end
  ensure
    Redis::Alfred.delete(format(OutlookMail::SyncConnectionJob::BACKOFF_KEY, id: backing_off.id)) if backing_off
  end
end
