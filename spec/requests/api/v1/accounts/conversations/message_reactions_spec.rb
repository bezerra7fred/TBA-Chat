require 'rails_helper'

describe 'message reactions', type: :request do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :administrator) }
  let(:inbox) { create(:inbox, account: account) }
  let(:conversation) { create(:conversation, account: account, inbox: inbox, assignee: agent) }
  let(:message) { create(:message, account: account, inbox: inbox, conversation: conversation) }
  let(:headers) { agent.create_new_auth_token }

  before { create(:inbox_member, user: agent, inbox: inbox) }

  def react(emoji)
    post "/api/v1/accounts/#{account.id}/conversations/#{conversation.display_id}/messages/#{message.id}/reactions",
         params: { emoji: emoji },
         headers: headers,
         as: :json
  end

  it 'accepts the handshake emoji' do
    react("\u{1F91D}")

    expect(response).to have_http_status(:success)

    reactions = message.reload.content_attributes.with_indifferent_access[:reactions]
    expect(reactions.map { |reaction| reaction[:emoji] || reaction['emoji'] }).to include("\u{1F91D}")
  end

  it 'still refuses an emoji outside the allowlist' do
    react("\u{1F680}")

    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body['error']).to eq('Invalid reaction')
  end
end

