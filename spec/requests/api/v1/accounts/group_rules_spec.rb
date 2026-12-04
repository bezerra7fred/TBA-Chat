require 'rails_helper'

describe 'group conversation rules', type: :request do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :administrator) }
  let(:inbox) { create(:inbox, account: account) }
  let(:group_contact) { create(:contact, account: account, identifier: '120363000000000000@g.us') }
  let(:conversation) do
    create(:conversation, account: account, inbox: inbox, contact: group_contact, status: :open)
  end
  let(:headers) { agent.create_new_auth_token }

  before { create(:inbox_member, user: agent, inbox: inbox) }

  it 'refuses to assign an agent to a group' do
    post "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}/assignments",
         params: { assignee_id: agent.id },
         headers: headers,
         as: :json

    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body['error']).to eq('group_conversations_cannot_be_changed')
    expect(conversation.reload.assignee).to be_nil
  end

  it 'refuses a status change on a group' do
    post "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}/toggle_status",
         params: { status: 'resolved' },
         headers: headers,
         as: :json

    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body['error']).to eq('group_conversations_cannot_be_changed')
    expect(conversation.reload.status).to eq('open')
  end

  it 'refuses snoozing a group' do
    post "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}/toggle_status",
         params: { status: 'snoozed', snoozed_until: 1.day.from_now.iso8601 },
         headers: headers,
         as: :json

    expect(response).to have_http_status(:unprocessable_entity)
    expect(conversation.reload.status).to eq('open')
  end
end


