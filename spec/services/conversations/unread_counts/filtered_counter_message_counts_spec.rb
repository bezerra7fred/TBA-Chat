require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::FilteredCounter do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:visible_inbox) { create(:inbox, account: account) }
  let(:now) { Time.zone.parse('2026-06-29 10:00:00 UTC') }
  let(:filtered_store) { Conversations::UnreadCounts::FilteredCountStore }

  before do
    create(:inbox_member, user: agent, inbox: visible_inbox)
    account.enable_features!(:unread_message_badges)
  end

  after do
    Redis::Alfred.scan_each(match: "UNREAD_CONVERSATIONS::V2::ACCOUNT::#{account.id}*") { |key| Redis::Alfred.delete(key) }
  end

  it 'sums messages instead of conversations for a saved folder query' do
    conversation = create_visible_unread_conversation(messages: 2)
    create(:label, account: account, title: 'billing', show_on_sidebar: true)
    conversation.update_labels(['billing'])

    query = { payload: [{ attribute_key: 'labels', filter_operator: 'equal_to', values: ['billing'], query_operator: nil }] }
    expect(Conversations::UnreadCounts::FilterQueryCounter.new(account: account, user: agent, query: query).perform).to eq(1)
    expect(
      Conversations::UnreadCounts::FilterQueryCounter.new(account: account, user: agent, query: query).perform_messages
    ).to eq(2)
  end

  it 'adds message totals for mentions, participation, unattended and folders' do
    mentioned = create_visible_unread_conversation(messages: 2)
    create(:mention, account: account, conversation: mentioned, user: agent)
    create(:conversation_participant, account: account, conversation: mentioned, user: agent)
    custom_filter = create(
      :custom_filter,
      account: account,
      user: agent,
      filter_type: :conversation,
      query: { payload: [{ attribute_key: 'status', filter_operator: 'equal_to', values: ['open'], query_operator: nil }] }
    )

    result = described_class.new(account: account, user: agent, now: now).perform

    expect(result).to include(
      mentions_count: 1,
      participating_count: 1,
      mentions_messages_count: 2,
      participating_messages_count: 2
    )
    expect(result[:folder_messages]).to eq(custom_filter.id.to_s => 2)
    expect(filtered_store.filter_count(account_id: account.id, filter_id: custom_filter.id)[:message_count]).to eq(2)
  end

  def create_visible_unread_conversation(messages: 1)
    conversation = create(:conversation, account: account, inbox: visible_inbox, agent_last_seen_at: 1.hour.ago)
    messages.times do |index|
      create(
        :message,
        account: account,
        inbox: visible_inbox,
        conversation: conversation,
        message_type: :incoming,
        created_at: (5 - index).minutes.ago
      )
    end
    conversation
  end
end
