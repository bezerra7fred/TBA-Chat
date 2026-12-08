require 'rails_helper'

RSpec.describe 'Conversation Movidesk ticket', type: :request do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:conversation) { create(:conversation, account: account, movidesk_ticket_number: 'MD-100') }
  let(:url) { "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}" }

  before { create(:inbox_member, user: agent, inbox: conversation.inbox) }

  it 'requires authentication' do
    patch url, params: { movidesk_ticket_number: 'MD-200' }, as: :json
    expect(response).to have_http_status(:unauthorized)
    expect(conversation.reload.movidesk_ticket_number).to eq('MD-100')
  end

  it 'lets a non-assignee agent update and read the ticket through the attributes endpoint' do
    patch url, params: { movidesk_ticket_number: 'MD-200' }, headers: agent.create_new_auth_token, as: :json

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body['movidesk_ticket_number']).to eq('MD-200')
    expect(conversation.reload.movidesk_ticket_number).to eq('MD-200')

    get url, headers: agent.create_new_auth_token, as: :json
    expect(response.parsed_body['movidesk_ticket_number']).to eq('MD-200')
  end

  it 'lets administrators update without inbox membership' do
    administrator = create(:user, account: account, role: :administrator)
    patch url, params: { movidesk_ticket_number: 'MD-200' }, headers: administrator.create_new_auth_token, as: :json

    expect(response).to have_http_status(:ok)
    expect(conversation.reload.movidesk_ticket_number).to eq('MD-200')
  end

  it 'keeps existing conversation visibility restrictions' do
    outsider = create(:user, account: account, role: :agent)
    patch url, params: { movidesk_ticket_number: 'MD-200' }, headers: outsider.create_new_auth_token, as: :json

    expect(response).to have_http_status(:unauthorized)
    expect(conversation.reload.movidesk_ticket_number).to eq('MD-100')
  end

  it 'rejects access to another account even with a valid agent token' do
    foreign_conversation = create(:conversation, movidesk_ticket_number: 'FOREIGN-100')
    patch "/api/v1/accounts/#{foreign_conversation.account_id}/conversations/#{foreign_conversation.display_id}",
          params: { movidesk_ticket_number: 'MD-200' }, headers: agent.create_new_auth_token, as: :json

    expect(response.status).to(satisfy { |status| [401, 404].include?(status) })
    expect(foreign_conversation.reload.movidesk_ticket_number).to eq('FOREIGN-100')
    expect(conversation.reload.movidesk_ticket_number).to eq('MD-100')
  end

  ['x' * 33, 'MD 200', "MD\t200", "MD\n200", "MD\u00a0200", ''].each do |value|
    it "rejects invalid ticket #{value.inspect} without changing the stored value" do
      patch url, params: { movidesk_ticket_number: value }, headers: agent.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unprocessable_content)
      expect(conversation.reload.movidesk_ticket_number).to eq('MD-100')
    end
  end

  it 'clears the ticket with null and ignores unpermitted account changes' do
    patch url, params: { movidesk_ticket_number: nil, account_id: create(:account).id },
               headers: agent.create_new_auth_token, as: :json

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body['movidesk_ticket_number']).to be_nil
    expect(conversation.reload.movidesk_ticket_number).to be_nil
    expect(conversation.account_id).to eq(account.id)
  end

  it 'finds the ticket in the list search without requiring messages' do
    get "/api/v1/accounts/#{account.id}/conversations/search", params: { q: 'MD-100', assignee_type: 'all' },
                                                               headers: agent.create_new_auth_token, as: :json

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch('payload').map { |item| item['id'] }).to eq([conversation.display_id])
    expect(response.parsed_body.dig('payload', 0, 'movidesk_ticket_number')).to eq('MD-100')
  end
end
