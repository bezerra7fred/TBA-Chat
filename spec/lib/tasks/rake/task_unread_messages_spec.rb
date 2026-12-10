require 'rake'
require 'rails_helper'

RSpec.describe Rake::Task do
  describe 'unread_messages tasks' do
    let(:account) { create(:account) }
    let(:inbox) { create(:inbox, account: account) }
    let(:store) { Conversations::UnreadCounts::MessageCountStore }
    let(:activate_task) { described_class['unread_messages:activate'] }
    let(:deactivate_task) { described_class['unread_messages:deactivate'] }

    before do
      activate_task.reenable
      deactivate_task.reenable
      allow($stdout).to receive(:puts)
    end

    after { store.clear_account!(account.id) }

    def two_green_readings
      2.times { store.record_detection!(account_id: account.id, green: true) }
    end

    def build_ready_snapshot
      store.sync_conversation(
        account_id: account.id,
        conversation_id: 1,
        new_total: 3,
        fields: [store.message_inbox_field(inbox.id)]
      )
      store.mark_ready!(account.id)
    end

    it 'enqueues exactly one refresh build after enabling the flag' do
      build_ready_snapshot
      two_green_readings

      expect { activate_task.invoke(account.id.to_s) }
        .to have_enqueued_job(Conversations::UnreadCounts::MessageBuildJob)
        .with(account.id, refresh: true).exactly(:once)
      expect(account.reload.feature_enabled?(:unread_message_badges)).to be(true)
    end

    it 'preserves the validated snapshot when the flag is enabled' do
      build_ready_snapshot
      two_green_readings

      activate_task.invoke(account.id.to_s)

      expect(store.ready?(account.id)).to be(true)
      expect(store.inbox_total(account.id)).to eq(3)
    end

    it 'expires the filtered snapshots when enabling the flag' do
      account.enable_features!(:unread_count_for_filters)
      user = create(:user, account: account)
      build_ready_snapshot
      two_green_readings
      user_id = user.id
      store_class = Conversations::UnreadCounts::FilteredCountStore
      account_version = store_class.conversation_version(account.id)
      user_version = store_class.built_in_filter_version(account_id: account.id, user_id: user_id)

      activate_task.invoke(account.id.to_s)

      expect(store_class.conversation_version(account.id)).to eq(account_version + 1)
      expect(store_class.built_in_filter_version(account_id: account.id, user_id: user_id)).to eq(user_version + 1)
    end

    it 'does not enqueue a build when the flag is disabled' do
      account.enable_features!(:unread_message_badges)

      expect { deactivate_task.invoke(account.id.to_s) }
        .not_to have_enqueued_job(Conversations::UnreadCounts::MessageBuildJob)
      expect(account.reload.feature_enabled?(:unread_message_badges)).to be(false)
    end
  end
end
