require 'rails_helper'

RSpec.describe 'Api::V1::Accounts::Conversations::MentionableUsers' do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account) }
  let(:other_agent) { create(:user, account: account) }
  let(:admin) { create(:user, account: account) }
  let(:inbox) { create(:inbox, account: account) }
  let!(:conversation) { create(:conversation, account: account, inbox: inbox, assignee: agent) }

  before do
    admin.account_users.first.update!(role: 'administrator')
    create(:inbox_member, user: agent, inbox: inbox)
    create(:inbox_member, user: other_agent, inbox: inbox)
  end

  it 'lists only inbox members and administrators, without the current user' do
    get "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}/mentionable_users",
        headers: agent.create_new_auth_token, as: :json

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.pluck('id')).to contain_exactly(other_agent.id, admin.id)
  end

  it 'does not expose a conversation from another account' do
    other_account = create(:account)
    other_conversation = create(:conversation, account: other_account)
    other_conversation.update!(display_id: 999)

    get "/api/v1/accounts/#{account.id}/conversations/#{other_conversation.display_id}/mentionable_users",
        headers: agent.create_new_auth_token, as: :json

    expect(response).to have_http_status(:not_found)
  end

  it 'does not expose names to an agent without access to the conversation' do
    outsider = create(:user, account: account)

    get "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}/mentionable_users",
        headers: outsider.create_new_auth_token, as: :json

    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body.to_s).not_to include(other_agent.name)
  end
end
