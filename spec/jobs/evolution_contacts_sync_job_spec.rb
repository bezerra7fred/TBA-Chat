require 'rails_helper'

RSpec.describe EvolutionContactsSyncJob do
  let!(:account) { create(:account) }
  let(:service) { instance_double(Evolution::ContactsSyncService, perform: {}) }

  around do |example|
    with_modified_env EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID: account.id.to_s, EVOLUTION_CONTACTS_SYNC_ENABLED: 'true' do
      example.run
    end
  end

  before do
    Redis::Alfred.delete(described_class::LOCK_KEY)
    allow(Evolution::ContactsSyncService).to receive(:new).with(account: account).and_return(service)
  end

  it 'runs on the scheduled jobs queue' do
    expect(described_class.new.queue_name).to eq('scheduled_jobs')
  end

  it 'syncs the configured account and releases the lock' do
    described_class.perform_now

    expect(service).to have_received(:perform)
    expect(Redis::Alfred.get(described_class::LOCK_KEY)).to be_nil
  end

  it 'skips while another run holds the lock' do
    Redis::Alfred.set(described_class::LOCK_KEY, 'other', nx: true, ex: 60)

    described_class.perform_now

    expect(service).not_to have_received(:perform)
    expect(Redis::Alfred.get(described_class::LOCK_KEY)).to eq('other')
  ensure
    Redis::Alfred.delete(described_class::LOCK_KEY)
  end

  ['', 'false'].each do |value|
    it "does not run when EVOLUTION_CONTACTS_SYNC_ENABLED is #{value.inspect}" do
      with_modified_env EVOLUTION_CONTACTS_SYNC_ENABLED: value do
        described_class.perform_now
      end

      expect(service).not_to have_received(:perform)
    end
  end

  it 'does not run when EVOLUTION_CONTACTS_SYNC_ENABLED is missing' do
    with_modified_env EVOLUTION_CONTACTS_SYNC_ENABLED: nil do
      described_class.perform_now
    end

    expect(service).not_to have_received(:perform)
  end

  [nil, '', '  '].each do |value|
    it "does not run and logs an error when EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID is #{value.inspect}" do
      allow(Rails.logger).to receive(:error)

      with_modified_env EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID: value do
        described_class.perform_now
      end

      expect(service).not_to have_received(:perform)
      expect(Rails.logger).to have_received(:error).with(/EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID is not set/)
    end
  end

  it 'does not run for an account that does not exist' do
    allow(Rails.logger).to receive(:error)

    with_modified_env EVOLUTION_CONTACTS_SYNC_ACCOUNT_ID: (account.id + 1000).to_s do
      described_class.perform_now
    end

    expect(service).not_to have_received(:perform)
    expect(Rails.logger).to have_received(:error).with(/not found/)
  end
end
