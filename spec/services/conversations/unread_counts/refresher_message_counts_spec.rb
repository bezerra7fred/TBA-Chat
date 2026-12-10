require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::Refresher do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }
  let(:label) { create(:label, account: account, title: 'urgent', show_on_sidebar: true) }
  let(:store) { Conversations::UnreadCounts::Store }
  let(:message_store) { Conversations::UnreadCounts::MessageCountStore }

  before do
    account.enable_features!(:conversation_unread_counts, :unread_message_badges)
    Conversations::UnreadCounts::Builder.new(account).build_base!
  end

  after do
    store.clear_account!(account.id)
    message_store.clear_account!(account.id)
  end

  it 'adds the message total when an incoming message arrives' do
    conversation = create_unread_conversation(account: account, inbox: inbox, labels: [label.title])
    described_class.new(conversation).perform

    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :incoming, created_at: 4.minutes.ago)

    expect(described_class.new(conversation.reload).perform).to be(true)
    expect(message_store.totals(account_id: account.id, fields: [message_store.message_inbox_field(inbox.id)]))
      .to eq(message_store.message_inbox_field(inbox.id) => 2)
  end

  it 'zeroes the message total when the conversation is read' do
    conversation = create_unread_conversation(account: account, inbox: inbox)
    described_class.new(conversation).perform
    conversation.update!(agent_last_seen_at: 1.minute.from_now)

    described_class.new(conversation.reload).perform

    expect(message_store.inbox_total(account.id)).to eq(0)
  end

  it 'tracks the group total and zeroes it when the conversation is read' do
    group_contact = create(:contact, account: account, identifier: '120363000000000002@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: group_contact,
                                         agent_last_seen_at: 1.hour.ago)
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     message_type: :incoming, created_at: 4.minutes.ago)

    described_class.new(conversation).perform

    expect(message_store.totals(account_id: account.id, fields: [message_store.message_group_field]))
      .to eq(message_store.message_group_field => 1)

    conversation.update!(agent_last_seen_at: 1.minute.from_now)
    described_class.new(conversation.reload).perform

    expect(message_store.totals(account_id: account.id, fields: [message_store.message_group_field]))
      .to eq(message_store.message_group_field => nil)
  end

  it 'moves the message total when the label changes' do
    conversation = create_unread_conversation(account: account, inbox: inbox, labels: [label.title])
    new_label = create(:label, account: account, title: 'billing', show_on_sidebar: true)
    described_class.new(conversation).perform

    conversation.update_labels([new_label.title])
    described_class.new(
      conversation.reload,
      changed_attributes: { label_list: [[label.title], [new_label.title]] }
    ).perform

    expect(
      message_store.totals(
        account_id: account.id,
        fields: [
          message_store.message_label_inbox_field(label.id, inbox.id),
          message_store.message_label_inbox_field(new_label.id, inbox.id)
        ]
      )
    ).to eq(
      message_store.message_label_inbox_field(label.id, inbox.id) => nil,
      message_store.message_label_inbox_field(new_label.id, inbox.id) => 1
    )
  end
end
