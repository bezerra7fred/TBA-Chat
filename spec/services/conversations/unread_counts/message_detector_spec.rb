require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::MessageDetector do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }
  let(:team) { create(:team, account: account, allow_auto_assign: false) }
  let(:store) { Conversations::UnreadCounts::MessageCountStore }
  let(:builder) { Conversations::UnreadCounts::MessageBuilder.new(account) }

  after { store.clear_account!(account.id) }

  it 'reports ok when Redis matches Postgres' do
    create_unread_conversation(account: account, inbox: inbox)
    builder.build!

    expect(described_class.new(account).perform).to include(ok: true, sql: 1, redis: 1)
  end

  it 'reports a mismatch without changing the counters' do
    conversation = create_unread_conversation(account: account, inbox: inbox)
    builder.build!
    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :incoming, created_at: 3.minutes.ago)

    result = described_class.new(account).perform

    expect(result).to include(ok: false, sql: 2, redis: 1)
  end

  it 'reports not_ready before the first build' do
    expect(described_class.new(account).perform).to include(ok: false, reason: 'not_ready')
  end

  it 'catches scope drift that leaves the inbox total unchanged' do
    conversation = create_unread_conversation(account: account, inbox: inbox, team: team)
    builder.build!
    store.sync_conversation(
      account_id: account.id,
      conversation_id: conversation.id,
      new_total: 1,
      fields: [store.message_inbox_field(inbox.id), store.message_team_inbox_field(team.id, inbox.id)]
    )

    result = described_class.new(account).perform

    expect(result[:sql]).to eq(1)
    expect(result[:redis]).to eq(1)
    expect(result).to include(ok: false, reason: 'scope_mismatch')
    expect(result[:scopes].first).to include(conversation_id: conversation.id)
  end

  it 'catches a groups total that drifted in a single inbox' do
    group_contact = create(:contact, account: account, identifier: '120363000000000003@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: group_contact,
                                         agent_last_seen_at: 1.hour.ago)
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     message_type: :incoming, created_at: 4.minutes.ago)
    builder.build!
    group_field = store.message_group_inbox_field(inbox.id)
    Redis::Alfred.with { |connection| connection.hincrby(store.message_totals_key(account.id), group_field, 1) }

    result = described_class.new(account).perform

    expect(result).to include(ok: false, reason: 'groups_mismatch')
    expect(result[:groups]).to include(inbox_id: inbox.id, sql: 1, redis: 2)
  end

  it 'stacks green readings and resets them on a failing one' do
    create_unread_conversation(account: account, inbox: inbox)
    builder.build!

    described_class.new(account).perform
    described_class.new(account).perform
    expect(store.green_streak(account.id)).to eq(2)
  end

  it 'disables the flag after two failing readings' do
    account.enable_features!(:unread_message_badges)
    conversation = create_unread_conversation(account: account, inbox: inbox)
    builder.build!
    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :incoming, created_at: 3.minutes.ago)

    described_class.new(account).perform
    expect(account.reload.feature_enabled?(:unread_message_badges)).to be(true)

    described_class.new(account).perform
    expect(account.reload.feature_enabled?(:unread_message_badges)).to be(false)
  end
end
