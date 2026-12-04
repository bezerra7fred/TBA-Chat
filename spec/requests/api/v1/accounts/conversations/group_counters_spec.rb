require 'rails_helper'

describe 'conversation group counters', type: :request do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :administrator) }
  let(:inbox) { create(:inbox, account: account) }
  let(:headers) { agent.create_new_auth_token }
  let(:group_contact) { create(:contact, account: account, identifier: '120363000000000123@g.us') }

  before do
    create(:inbox_member, user: agent, inbox: inbox)
    create(:conversation, account: account, inbox: inbox, contact: group_contact, status: :open)
    create(:conversation, account: account, inbox: inbox, contact: group_contact, status: :resolved)
    create(:conversation, account: account, inbox: inbox, status: :open)
  end

  it 'serializes groups_count in the conversation meta endpoint' do
    get "/api/v1/accounts/#{account.id}/conversations/meta",
        params: { status: 'open' },
        headers: headers,
        as: :json

    expect(response).to have_http_status(:success)
    expect(response.parsed_body.dig('meta', 'groups_count')).to eq(1)
  end

  it 'serializes groups_count in the conversation index endpoint' do
    get "/api/v1/accounts/#{account.id}/conversations",
        params: { status: 'open', conversation_type: 'group' },
        headers: headers,
        as: :json

    expect(response).to have_http_status(:success)
    expect(response.parsed_body.dig('data', 'meta', 'groups_count')).to eq(1)
  end

  it 'serializes groups_count in the filtered conversation endpoint' do
    post "/api/v1/accounts/#{account.id}/conversations/filter",
         headers: headers,
         params: { payload: [{ attribute_key: 'status', filter_operator: 'equal_to', values: ['open'] }] },
         as: :json

    expect(response).to have_http_status(:success)
    expect(response.parsed_body.dig('meta', 'groups_count')).to eq(1)
  end
end
