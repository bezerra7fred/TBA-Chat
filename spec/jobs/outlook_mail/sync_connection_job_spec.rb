require 'rails_helper'

RSpec.describe OutlookMail::SyncConnectionJob do
  let(:connection) { create(:personal_outlook_connection) }
  let(:backoff_key) { format(described_class::BACKOFF_KEY, id: connection.id) }
  let(:lock_key) { format(described_class::LOCK_KEY, id: connection.id) }

  after do
    Redis::Alfred.delete(backoff_key)
    Redis::Alfred.delete(lock_key)
  end

  it 'backs off with jitter when Graph throttles, without raising' do
    allow(OutlookMail::SyncService).to receive(:new).and_raise(OutlookMail::GraphClient::Throttled.new(429, 20))

    expect { described_class.perform_now(connection.id) }.not_to raise_error
    expect(described_class.backing_off?(connection.id)).to be(true)
    expect(Redis::Alfred.ttl(backoff_key)).to be_between(21, 35)
  end

  it 'never overlaps two runs of the same connection' do
    Redis::Alfred.set(lock_key, 'running', nx: true, ex: 60)
    allow(OutlookMail::SyncService).to receive(:new)

    expect { described_class.perform_now(connection.id) }.not_to raise_error
    expect(OutlookMail::SyncService).not_to have_received(:new)
  end

  it 'records an error status and backs off on Graph failures' do
    allow(OutlookMail::SyncService).to receive(:new).and_raise(OutlookMail::GraphClient::Error.new(500))

    described_class.perform_now(connection.id)

    expect(connection.reload).to be_error
    expect(connection.last_error_code).to eq('graph_500')
    expect(described_class.backing_off?(connection.id)).to be(true)
  end

  it 'skips expired connections' do
    connection.update!(status: :expired)
    allow(OutlookMail::SyncService).to receive(:new)

    described_class.perform_now(connection.id)

    expect(OutlookMail::SyncService).not_to have_received(:new)
  end
end
