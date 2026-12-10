require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::MessageBuilder do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }
  let(:label) { create(:label, account: account, title: 'billing', show_on_sidebar: true) }
  let(:team) { create(:team, account: account, allow_auto_assign: false) }
  let(:store) { Conversations::UnreadCounts::MessageCountStore }

  after { store.clear_account!(account.id) }

  it 'builds message totals across inbox, label, team and assignment scopes' do
    conversation = create_unread_conversation(account: account, inbox: inbox, labels: [label.title], team: team)
    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :incoming, created_at: 4.minutes.ago)

    described_class.new(account).build!

    expect(store.ready?(account.id)).to be(true)
    expect(
      store.totals(
        account_id: account.id,
        fields: [
          store.message_inbox_field(inbox.id),
          store.message_label_inbox_field(label.id, inbox.id),
          store.message_team_inbox_field(team.id, inbox.id),
          store.message_inbox_unassigned_field(inbox.id)
        ]
      )
    ).to eq(
      store.message_inbox_field(inbox.id) => 2,
      store.message_label_inbox_field(label.id, inbox.id) => 2,
      store.message_team_inbox_field(team.id, inbox.id) => 2,
      store.message_inbox_unassigned_field(inbox.id) => 2
    )
    expect(store.inbox_total(account.id)).to eq(2)
  end

  it 'keeps only unread incoming messages of open conversations' do
    conversation = create_unread_conversation(account: account, inbox: inbox)
    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :outgoing, created_at: 3.minutes.ago)
    resolved = create_unread_conversation(account: account, inbox: inbox)
    resolved.update!(status: :resolved)

    described_class.new(account).build!

    expect(store.inbox_total(account.id)).to eq(1)
  end

  it 'is idempotent when run twice' do
    create_unread_conversation(account: account, inbox: inbox)
    builder = described_class.new(account)

    builder.build!
    first_total = store.inbox_total(account.id)
    builder.build!

    expect(store.inbox_total(account.id)).to eq(first_total)
  end

  it 'adds the group field only for group conversations' do
    group_contact = create(:contact, account: account, identifier: '120363000000000001@g.us')
    group_conversation = create(
      :conversation,
      account: account,
      inbox: inbox,
      contact: group_contact,
      agent_last_seen_at: 1.hour.ago
    )
    create(
      :message,
      account: account,
      inbox: inbox,
      conversation: group_conversation,
      message_type: :incoming,
      created_at: 4.minutes.ago
    )
    direct_conversation = create_unread_conversation(account: account, inbox: inbox)

    described_class.new(account).build!

    group_field = store.message_group_inbox_field(inbox.id)
    expect(store.totals(account_id: account.id, fields: [group_field]))
      .to eq(group_field => 1)
    expect(store.read_conversation_entry(account_id: account.id, conversation_id: group_conversation.id))
      .to include(group_field)
    expect(store.read_conversation_entry(account_id: account.id, conversation_id: direct_conversation.id))
      .not_to include(group_field)
  end

  it 'keeps the group scope through a rebuild that replays a dirty conversation' do
    group_contact = create(:contact, account: account, identifier: '120363000000000008@g.us')
    group_conversation = create(
      :conversation,
      account: account,
      inbox: inbox,
      contact: group_contact,
      agent_last_seen_at: 1.hour.ago
    )
    create(
      :message,
      account: account,
      inbox: inbox,
      conversation: group_conversation,
      message_type: :incoming,
      created_at: 4.minutes.ago
    )
    described_class.new(account).build!
    store.sync_conversation(
      account_id: account.id,
      conversation_id: group_conversation.id,
      new_total: 7,
      fields: [store.message_inbox_field(inbox.id)]
    )

    described_class.new(account).build!

    group_field = store.message_group_inbox_field(inbox.id)
    expect(store.totals(account_id: account.id, fields: [group_field])).to eq(group_field => 1)
    expect(store.read_conversation_entry(account_id: account.id, conversation_id: group_conversation.id))
      .to include(group_field)
  end

  it 'builds an account without unread messages and marks it ready' do
    described_class.new(account).build!

    expect(store.ready?(account.id)).to be(true)
    expect(store.inbox_total(account.id)).to eq(0)
  end

  it 'uses a short build lock so an interrupted build can retry' do
    expect(Conversations::UnreadCounts::BUILD_LOCK_TTL).to be <= 15.minutes.to_i
  end

  it 'renews the build lock after each batch' do
    stub_const('Conversations::UnreadCounts::MessageBuilder::BATCH_SIZE', 1)
    2.times { create_unread_conversation(account: account, inbox: inbox) }

    lock_manager = instance_double(Redis::LockManager, acquire: 'token', refresh: true, release: true)
    described_class.new(account, lock_manager: lock_manager).build!

    expect(lock_manager).to have_received(:refresh).at_least(:twice)
  end

  it 'replays conversations that changed during the build' do
    conversation = create_unread_conversation(account: account, inbox: inbox)
    store.sync_conversation(
      account_id: account.id,
      conversation_id: conversation.id,
      new_total: 5,
      fields: [store.message_inbox_field(inbox.id)]
    )

    described_class.new(account).build!

    expect(store.inbox_total(account.id)).to eq(1)
  end

  it 'keeps a conversation resolved before the rebuild out of the replayed totals' do
    account.enable_features!(:conversation_unread_counts, :unread_count_for_filters, :unread_message_badges)
    conversation = create_unread_conversation(account: account, inbox: inbox)
    create_unread_conversation(account: account, inbox: inbox)

    described_class.new(account).build!
    expect(store.inbox_total(account.id)).to eq(2)

    # The production path has the conversation counters ready, so the status
    # change refreshes the message total and marks the conversation dirty.
    Conversations::UnreadCounts::Store.mark_base_ready!(account.id)
    conversation.update!(status: :resolved)
    Conversations::UnreadCounts::Notifier.new(conversation).perform
    expect(store.inbox_total(account.id)).to eq(1)

    # Rebuild twice: the first run must not reapply the resolved conversation and
    # the second run has to keep the same total, so the rebuild is idempotent.
    described_class.new(account).build!
    expect(store.inbox_total(account.id)).to eq(1)

    described_class.new(account).build!
    expect(store.inbox_total(account.id)).to eq(1)
  end
end
