require 'rails_helper'

RSpec.describe ConversationFinder do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:inbox) { create(:inbox, account: account) }
  let(:params) { { q: 'MD-100', assignee_type: 'all' } }

  before do
    create(:inbox_member, user: agent, inbox: inbox)
    Current.account = account
  end

  after { Current.account = nil }

  it 'finds an exact ticket without messages, including resolved conversations' do
    matching = create(:conversation, account: account, inbox: inbox, status: :resolved, movidesk_ticket_number: 'MD-100')
    create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-1000')

    result = described_class.new(agent, params).perform
    expect(result[:conversations].map(&:id)).to eq([matching.id])
    expect(result[:count][:all_count]).to eq(1)
  end

  it 'keeps message search and counts each conversation only once' do
    matching = create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-100')
    create_list(:message, 2, account: account, inbox: inbox, conversation: matching, content: 'MD-100')
    message_match = create(:conversation, account: account, inbox: inbox)
    create(:message, account: account, inbox: inbox, conversation: message_match, content: 'About MD-100')

    result = described_class.new(agent, params).perform
    expect(result[:conversations].map(&:id)).to contain_exactly(matching.id, message_match.id)
    expect(result[:count][:all_count]).to eq(2)
  end

  it 'lists only conversations with a ticket when movidesk_ticket is set' do
    matching = create(:conversation, account: account, inbox: inbox, status: :resolved,
                                     movidesk_ticket_number: 'MD-100')
    create(:conversation, account: account, inbox: inbox)

    result = described_class.new(
      agent,
      { assignee_type: 'all', status: 'all', movidesk_ticket: 'true' }
    ).perform

    expect(result[:conversations].map(&:id)).to contain_exactly(matching.id)
    expect(result[:count][:all_count]).to eq(1)
  end

  it 'searches the exact ticket and ignores message matches when movidesk_ticket is set' do
    matching = create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-100')
    create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-1000')
    message_match = create(:conversation, account: account, inbox: inbox)
    create(:message, account: account, inbox: inbox, conversation: message_match, content: 'MD-100')

    result = described_class.new(
      agent,
      { q: 'MD-100', assignee_type: 'all', status: 'all', movidesk_ticket: 'true' }
    ).perform

    expect(result[:conversations].map(&:id)).to eq([matching.id])
  end

  it 'does not expose matching tickets in another account or inaccessible inbox' do
    matching = create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-100')
    create(:conversation, account: account, movidesk_ticket_number: 'MD-100')
    create(:conversation, movidesk_ticket_number: 'MD-100')

    result = described_class.new(agent, params).perform
    expect(result[:conversations].map(&:id)).to eq([matching.id])
    expect(result[:count][:all_count]).to eq(1)
  end
end
