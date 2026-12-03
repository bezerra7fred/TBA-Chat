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
    expect(response.parsed_body['users'].pluck('id')).to contain_exactly(other_agent.id, admin.id)
    expect(response.parsed_body['contacts']).to eq([])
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

  describe 'group participants' do
    let(:group_contact) { create(:contact, account: account, identifier: '120363012345678901@g.us') }
    let!(:group_conversation) do
      create(:conversation, account: account, inbox: inbox, assignee: agent, contact: group_contact)
    end

    def group_message(content)
      create(:message, account: account, inbox: inbox, conversation: group_conversation,
                       message_type: :incoming, sender: group_contact, content: content)
    end

    it 'lists the participants of this group as contacts, never as users' do
      saved = create(:contact, account: account, name: 'Aliatar', phone_number: '+554799554804')
      group_message("**+55 47 9955-4804 - Aliatar:**\nBom dia")
      group_message("**+55 11 90000-0000 - Estranho:**\nOi")

      get "/api/v1/accounts/#{account.id}/conversations/#{group_conversation.display_id}/mentionable_users",
          headers: agent.create_new_auth_token, as: :json

      contacts = response.parsed_body['contacts']
      expect(contacts.size).to eq(2)
      expect(contacts.find { |contact| contact['id'] == saved.id }).to include('name' => 'Aliatar', 'saved' => true)
      expect(contacts.find { |contact| contact['name'] == 'Estranho' }).to include('id' => nil, 'saved' => false)
    end

    it 'does not leak a participant of another group' do
      other_group = create(:conversation, account: account, inbox: inbox,
                                          contact: create(:contact, account: account, identifier: '120363000000000000@g.us'))
      create(:message, account: account, inbox: inbox, conversation: other_group,
                       message_type: :incoming, sender: other_group.contact,
                       content: "**+55 21 98888-7777 - Outro Grupo:**\nOi")
      group_message("**+55 47 9955-4804 - Aliatar:**\nBom dia")

      get "/api/v1/accounts/#{account.id}/conversations/#{group_conversation.display_id}/mentionable_users",
          headers: agent.create_new_auth_token, as: :json

      expect(response.parsed_body['contacts'].pluck('phone_number')).to eq(['+554799554804'])
    end
  end
end
