require 'rails_helper'

describe NotificationSettings::EnableDefaultPushFlags do
  let!(:account) { create(:account) }
  let!(:user) { create(:user, account: account) }
  let(:setting) { user.notification_settings.find_by(account_id: account.id) }

  it 'enables the four default flags and keeps the others' do
    setting.selected_push_flags = [:push_conversation_mention]
    setting.save!

    described_class.new.perform

    setting.reload
    expect(setting.push_conversation_creation?).to be(true)
    expect(setting.push_conversation_assignment?).to be(true)
    expect(setting.push_assigned_conversation_new_message?).to be(true)
    expect(setting.push_participating_conversation_new_message?).to be(true)
    expect(setting.push_conversation_mention?).to be(true)
  end

  it 'reports the previous flags for rollback' do
    setting.selected_push_flags = [:push_conversation_mention]
    setting.save!
    previous = setting.push_flags

    changes = described_class.new.perform

    expect(changes.size).to eq(1)
    expect(changes.first[:user_id]).to eq(user.id)
    expect(changes.first[:previous_flags]).to eq(previous)
    expect(changes.first[:current_flags]).to be > previous
  end

  it 'changes nothing on a second run' do
    described_class.new.perform

    expect { described_class.new.perform }
      .not_to(change { setting.reload.push_flags })
    expect(described_class.new.perform).to be_empty
  end
end
