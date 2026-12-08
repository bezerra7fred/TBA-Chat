require 'rails_helper'

RSpec.describe SearchService do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:inbox) { create(:inbox, account: account) }

  before do
    create(:inbox_member, user: agent, inbox: inbox)
    Current.account = account
  end

  after { Current.account = nil }

  it 'searches an exact Movidesk ticket while preserving account and inbox scope' do
    matching = create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-100')
    create(:conversation, account: account, inbox: inbox, movidesk_ticket_number: 'MD-1000')
    create(:conversation, account: account, movidesk_ticket_number: 'MD-100')
    create(:conversation, movidesk_ticket_number: 'MD-100')

    result = described_class.new(current_user: agent, current_account: account, params: { q: 'MD-100' }, search_type: 'Conversation').perform

    expect(result[:conversations].map(&:id)).to eq([matching.id])
  end
end
