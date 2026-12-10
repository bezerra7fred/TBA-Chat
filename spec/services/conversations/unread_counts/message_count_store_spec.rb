require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::MessageCountStore do
  let(:account) { create(:account) }
  let(:store) { described_class }

  after { store.clear_account!(account.id) }

  it 'adds the total once and keeps the update idempotent' do
    fields = [store.message_inbox_field(1), store.message_label_inbox_field(2, 1)]

    expect(store.sync_conversation(account_id: account.id, conversation_id: 10, new_total: 2, fields: fields)).to be(true)
    expect(store.totals(account_id: account.id, fields: fields)).to eq(fields[0] => 2, fields[1] => 2)

    expect(store.sync_conversation(account_id: account.id, conversation_id: 10, new_total: 2, fields: fields)).to be(false)
    expect(store.totals(account_id: account.id, fields: fields)).to eq(fields[0] => 2, fields[1] => 2)

    store.sync_conversation(account_id: account.id, conversation_id: 10, new_total: 3, fields: fields)
    expect(store.totals(account_id: account.id, fields: fields)).to eq(fields[0] => 3, fields[1] => 3)

    store.sync_conversation(account_id: account.id, conversation_id: 10, new_total: 0, fields: fields)
    expect(store.totals(account_id: account.id, fields: fields)).to eq(fields[0] => nil, fields[1] => nil)
  end

  it 'moves the contribution when the conversation changes scope' do
    old_fields = [store.message_inbox_field(1), store.message_label_inbox_field(5, 1)]
    new_fields = [store.message_inbox_field(2)]
    store.sync_conversation(account_id: account.id, conversation_id: 11, new_total: 2, fields: old_fields)

    store.sync_conversation(account_id: account.id, conversation_id: 11, new_total: 2, fields: new_fields)

    expect(store.totals(account_id: account.id, fields: old_fields)).to eq(old_fields[0] => nil, old_fields[1] => nil)
    expect(store.totals(account_id: account.id, fields: new_fields)).to eq(new_fields[0] => 2)
  end

  it 'clamps a drifted total at zero instead of going negative' do
    field = store.message_inbox_field(3)
    store.sync_conversation(account_id: account.id, conversation_id: 12, new_total: 5, fields: [field])
    Redis::Alfred.hset(store.message_totals_key(account.id), field, 1)

    store.sync_conversation(account_id: account.id, conversation_id: 12, new_total: 0, fields: [field])

    expect(store.totals(account_id: account.id, fields: [field])).to eq(field => nil)
  end

  it 'sums inbox fields only for the account total' do
    base = store.message_inbox_field(4)
    assignment = store.message_inbox_assignee_field(4, 7)
    store.sync_conversation(account_id: account.id, conversation_id: 13, new_total: 2, fields: [base, assignment])

    expect(store.inbox_total(account.id)).to eq(2)
  end

  it 'writes the ready marker and clears the whole namespace' do
    store.mark_ready!(account.id)
    expect(store.ready?(account.id)).to be(true)

    store.clear_account!(account.id)
    expect(store.ready?(account.id)).to be(false)
  end

  it 'swaps totals and conversations in one rename' do
    token = 'build-token'
    field = store.message_inbox_field(9)
    store.write_build_totals(
      account_id: account.id,
      token: token,
      entries: [{ conversation_id: 21, count: 3, fields: [field] }]
    )

    store.rename_build!(account_id: account.id, token: token)

    expect(store.totals(account_id: account.id, fields: [field])).to eq(field => 3)
    expect(store.read_conversation_entry(account_id: account.id, conversation_id: 21)).to eq("3|#{field}")
    expect(Redis::Alfred.exists?(store.message_build_totals_key(account.id, token))).to be(false)
    expect(Redis::Alfred.exists?(store.message_build_conversations_key(account.id, token))).to be(false)
  end

  it 'clears the live counters on rename when the build produced no keys' do
    store.sync_conversation(
      account_id: account.id,
      conversation_id: 22,
      new_total: 4,
      fields: [store.message_inbox_field(9)]
    )

    store.rename_build!(account_id: account.id, token: 'empty-build')

    expect(store.inbox_total(account.id)).to eq(0)
    expect(store.read_conversation_entry(account_id: account.id, conversation_id: 22)).to be_nil
  end

  it 'resets the green streak when a detection fails and the other way around' do
    store.record_detection!(account_id: account.id, green: true)
    store.record_detection!(account_id: account.id, green: true)
    expect(store.green_streak(account.id)).to eq(2)

    store.record_detection!(account_id: account.id, green: false)
    expect(store.green_streak(account.id)).to eq(0)
    expect(store.failure_streak(account.id)).to eq(1)

    store.record_detection!(account_id: account.id, green: true)
    expect(store.failure_streak(account.id)).to eq(0)
    expect(store.green_streak(account.id)).to eq(1)
  end
end
