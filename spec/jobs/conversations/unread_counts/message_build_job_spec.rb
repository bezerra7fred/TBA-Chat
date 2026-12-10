require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::MessageBuildJob do
  let(:account) { create(:account) }
  let(:store) { Conversations::UnreadCounts::MessageCountStore }
  let(:builder) { instance_double(Conversations::UnreadCounts::MessageBuilder, build!: 'token') }

  before do
    allow(Conversations::UnreadCounts::MessageBuilder).to receive(:new).and_return(builder)
  end

  after { store.clear_account!(account.id) }

  it 'skips the build when a ready snapshot exists and no refresh was requested' do
    account.enable_features!(:unread_message_badges)
    store.mark_ready!(account.id)

    described_class.perform_now(account.id)

    expect(builder).not_to have_received(:build!)
  end

  it 'rebuilds a ready snapshot when a refresh is requested' do
    account.enable_features!(:unread_message_badges)
    store.mark_ready!(account.id)

    described_class.perform_now(account.id, refresh: true)

    expect(builder).to have_received(:build!)
  end

  it 'does nothing while the flag is off' do
    store.mark_ready!(account.id)

    described_class.perform_now(account.id, refresh: true)

    expect(builder).not_to have_received(:build!)
  end

  it 'retries the refresh when another build holds the lock' do
    account.enable_features!(:unread_message_badges)
    allow(builder).to receive(:build!).and_return(false)

    expect { described_class.perform_now(account.id, refresh: true) }
      .to have_enqueued_job(described_class).with(account.id, refresh: true)
  end

  it 'does not retry a regular build that lost the lock' do
    account.enable_features!(:unread_message_badges)
    allow(builder).to receive(:build!).and_return(false)

    expect { described_class.perform_now(account.id) }
      .not_to have_enqueued_job(described_class)
  end
end
