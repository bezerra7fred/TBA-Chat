require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::Counter do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:inbox) { create(:inbox, account: account) }
  let(:label) { create(:label, account: account, title: 'billing', show_on_sidebar: true) }
  let(:team) { create(:team, account: account, allow_auto_assign: false) }
  let(:store) { Conversations::UnreadCounts::Store }
  let(:message_store) { Conversations::UnreadCounts::MessageCountStore }

  before do
    create(:inbox_member, user: agent, inbox: inbox)
    create(:team_member, user: agent, team: team)
  end

  after do
    store.clear_account!(account.id)
    message_store.clear_account!(account.id)
  end

  it 'does not add the message payload while the flag is off' do
    create_unread_conversation(account: account, inbox: inbox, labels: [label.title], team: team)

    result = described_class.new(account: account, user: agent).perform

    expect(result).not_to have_key(:message_counts)
  end

  it 'returns nil and enqueues the build while the message counters are not ready' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    create_unread_conversation(account: account, inbox: inbox, labels: [label.title], team: team)
    counter = described_class.new(account: account, user: agent)
    result = nil

    expect { result = counter.perform }
      .to have_enqueued_job(Conversations::UnreadCounts::MessageBuildJob).with(account.id)
    expect(result[:message_counts]).to be_nil
  end

  it 'enqueues one build for consecutive fetches while the counters are not ready' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    counter = described_class.new(account: account, user: agent)

    expect { 2.times { counter.perform } }
      .to have_enqueued_job(Conversations::UnreadCounts::MessageBuildJob).exactly(:once)
  end

  it 'reports the groups message total from the inboxes the agent can see' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    group_contact = create(:contact, account: account, identifier: '120363000000000004@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: group_contact,
                                         agent_last_seen_at: 1.hour.ago)
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     message_type: :incoming, created_at: 4.minutes.ago)
    Conversations::UnreadCounts::MessageBuilder.new(account).build!

    result = described_class.new(account: account, user: agent).perform

    expect(result[:message_counts]).to include(groups: 1)
  end

  it 'does not add group messages from an inbox the agent cannot see' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    other_inbox = create(:inbox, account: account)
    group_contact = create(:contact, account: account, identifier: '120363000000000005@g.us')
    conversation = create(:conversation, account: account, inbox: other_inbox, contact: group_contact,
                                         agent_last_seen_at: 1.hour.ago)
    create(:message, account: account, inbox: other_inbox, conversation: conversation,
                     message_type: :incoming, created_at: 4.minutes.ago)
    Conversations::UnreadCounts::MessageBuilder.new(account).build!

    result = described_class.new(account: account, user: agent).perform

    expect(result[:message_counts][:groups]).to be_nil
    expect(result[:message_counts][:inboxes]).not_to have_key(other_inbox.id.to_s)
  end

  it 'adds group messages from every visible inbox' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    other_inbox = create(:inbox, account: account)
    create(:inbox_member, user: agent, inbox: other_inbox)
    group_contact = create(:contact, account: account, identifier: '120363000000000006@g.us')
    conversation = create(:conversation, account: account, inbox: other_inbox, contact: group_contact,
                                         agent_last_seen_at: 1.hour.ago)
    create(:message, account: account, inbox: other_inbox, conversation: conversation,
                     message_type: :incoming, created_at: 4.minutes.ago)
    Conversations::UnreadCounts::MessageBuilder.new(account).build!

    result = described_class.new(account: account, user: agent).perform

    expect(result[:message_counts]).to include(groups: 1)
  end

  it 'keeps the groups count null when the agent has no visible inbox' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    agent_without_inbox = create(:user, account: account, role: :agent)
    group_contact = create(:contact, account: account, identifier: '120363000000000007@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: group_contact,
                                         agent_last_seen_at: 1.hour.ago)
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     message_type: :incoming, created_at: 4.minutes.ago)
    Conversations::UnreadCounts::MessageBuilder.new(account).build!

    result = described_class.new(account: account, user: agent_without_inbox).perform

    expect(result[:message_counts][:groups]).to be_nil
  end

  it 'returns message counts per scope when the counters are ready' do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    conversation = create_unread_conversation(account: account, inbox: inbox, labels: [label.title], team: team)
    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :incoming, created_at: 4.minutes.ago)
    Conversations::UnreadCounts::MessageBuilder.new(account).build!

    result = described_class.new(account: account, user: agent).perform

    expect(result[:message_counts]).to include(
      all: 2,
      inboxes: { inbox.id.to_s => 2 },
      labels: { label.id.to_s => 2 },
      teams: { team.id.to_s => 2 }
    )
  end
end
