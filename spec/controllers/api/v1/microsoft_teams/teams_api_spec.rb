require 'rails_helper'

RSpec.describe 'Personal Teams chats API', type: :request do
  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:account) { create(:account) }
  let(:owner) { create(:user, account: account, role: :agent) }
  let(:intruder) { create(:user, account: account, role: :administrator) }
  let!(:owner_connection) { create(:personal_teams_connection, user: owner, access_token: 'owner-token', ms_user_id: 'me-id') }
  let!(:owner_chat) { create(:teams_chat, user: owner, graph_id: '19:one@thread.v2', last_message_preview: 'Contrato sigiloso') }
  let(:headers) { owner.create_new_auth_token }
  let(:messages_url) { "#{graph}/me/chats/19:one@thread.v2/messages" }
  let(:first_page_query) { { '$top' => '50', '$orderby' => 'createdDateTime desc' } }

  def json
    response.parsed_body
  end

  def graph_message(id, text, from: 'other-id')
    { id: id, messageType: 'message', createdDateTime: Time.current.iso8601,
      from: { user: { id: from, displayName: 'Pessoa' } }, body: { contentType: 'html', content: "<p>#{text}</p>" } }
  end

  describe 'authentication and isolation' do
    it 'requires a signed-in user' do
      get '/api/v1/teams/chats', as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'refuses API access tokens and impersonation sessions' do
      get '/api/v1/teams/chats', headers: { api_access_token: owner.access_token.token }, as: :json
      expect(response).to have_http_status(:not_found)

      token = owner.create_token(impersonation: true, impersonated_by: 1)
      owner.save!
      get '/api/v1/teams/chats', headers: owner.build_auth_headers(token.token, token.client), as: :json
      expect(response).to have_http_status(:not_found)
    end

    it "never shows another user's chats, even to an administrator" do
      create(:personal_teams_connection, user: intruder)
      intruder_headers = intruder.create_new_auth_token

      get '/api/v1/teams/chats', params: { user_id: owner.id }, headers: intruder_headers
      expect(json['chats']).to eq([])
      expect(response.body).not_to include('Contrato sigiloso')

      get "/api/v1/teams/chats/#{owner_chat.id}/messages", headers: intruder_headers, as: :json
      expect(response).to have_http_status(:not_found)

      post "/api/v1/teams/chats/#{owner_chat.id}/messages", params: { client_ref: SecureRandom.uuid, text: 'x' },
                                                            headers: intruder_headers, as: :json
      expect(response).to have_http_status(:not_found)

      post "/api/v1/teams/chats/#{owner_chat.id}/read", headers: intruder_headers, as: :json
      expect(response).to have_http_status(:not_found)
      expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
    end

    it 'answers 404 to a chat id that is not a plain number, before reaching Graph' do
      read_at = owner_chat.local_read_at

      ["#{owner_chat.id}%2Fx", "#{owner_chat.id}%2Ex", "#{owner_chat.id}%2F", "#{owner_chat.id}x"].each do |chat_id|
        get "/api/v1/teams/chats/#{chat_id}/messages", headers: headers, as: :json
        expect([response.status, json]).to eq([404, { 'error' => 'not_found' }]), "GET #{chat_id}"

        post "/api/v1/teams/chats/#{chat_id}/messages", params: { client_ref: SecureRandom.uuid, text: 'x' }, headers: headers, as: :json
        expect([response.status, json]).to eq([404, { 'error' => 'not_found' }]), "POST #{chat_id}"

        post "/api/v1/teams/chats/#{chat_id}/read", headers: headers, as: :json
        expect([response.status, json]).to eq([404, { 'error' => 'not_found' }]), "read #{chat_id}"
      end

      expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
      expect(TeamsOutgoingMessage.count).to eq(0)
      expect(owner_chat.reload.local_read_at).to eq(read_at)
    end

    it 'answers 404 without a connection and creates nothing for the account' do
      %w[/api/v1/teams/chats/1/messages /api/v1/teams/hosted_content].each do |path|
        get path, headers: intruder.create_new_auth_token, as: :json
        expect(response).to have_http_status(:not_found), path
      end
      expect(Conversation.count + Contact.count).to eq(0)
    end
  end

  describe 'connection' do
    before { stub_outlook_app_config }

    it 'reports the status and starts a separate authorization with a nonce cookie' do
      get '/api/v1/teams/connection', headers: headers, as: :json
      expect(json).to include('connected' => true, 'email' => owner_connection.email, 'configured' => true)
      expect(response.body).not_to include('owner-token')

      post '/api/v1/teams/connection/authorize', headers: headers, as: :json
      expect(json['url']).to include('Chat.Read').and include('microsoft%2Fteams%2Fcallback')
      expect(Array(response.headers['Set-Cookie']).join(' ')).to include('microsoft_teams_oauth_nonce', 'path=/microsoft/teams/callback')
    end

    it 'disconnects Teams only, keeping the Outlook mailbox' do
      outlook = create(:personal_outlook_connection, user: owner)
      create(:outlook_mail_item, user: owner)
      create(:teams_outgoing_message, user: owner, teams_chat: owner_chat)

      delete '/api/v1/teams/connection', headers: headers, as: :json

      expect(response).to have_http_status(:no_content)
      expect(owner.reload.personal_teams_connection).to be_nil
      expect(owner.teams_chats.count + owner.teams_outgoing_messages.count).to eq(0)
      expect(outlook.reload).to be_present
      expect(owner.outlook_mail_items.count).to eq(1)
    end
  end

  describe 'chat list, read marker and unread count' do
    it 'lists metadata from the database without calling Graph' do
      get '/api/v1/teams/chats', headers: headers, as: :json

      expect(json['chats'].first).to include('id' => owner_chat.id, 'title' => 'Pessoa Teste', 'unread' => true,
                                             'last_message_preview' => 'Contrato sigiloso')
      expect(json['chats'].first.to_s).not_to include('19:one')
      expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
    end

    it 'marks a chat read locally only' do
      get '/api/v1/teams/unread_count', headers: headers, as: :json
      expect(json).to include('connected' => true, 'unread_count' => 1)

      post "/api/v1/teams/chats/#{owner_chat.id}/read", headers: headers, as: :json
      expect(json['unread']).to be(false)
      expect(owner_chat.reload.local_read_at).to be_present

      get '/api/v1/teams/unread_count', headers: headers, as: :json
      expect(json['unread_count']).to eq(0)
      expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
    end

    it 'answers the badge without a connection' do
      get '/api/v1/teams/unread_count', headers: intruder.create_new_auth_token, as: :json

      expect(json).to eq('connected' => false, 'unread_count' => 0)
    end
  end

  describe 'thread' do
    it 'reads the messages live, stores none of them and pages with an opaque token' do
      next_link = "#{messages_url}?$top=50&$skiptoken=page2"
      stub_request(:get, messages_url).with(query: first_page_query, headers: bearer('owner-token'))
                                      .to_return(graph_json({ 'value' => [graph_message('2', 'Corpo secreto')], '@odata.nextLink' => next_link }))
      stub_request(:get, next_link).to_return(graph_json({ value: [graph_message('1', 'Anterior')] }))

      get "/api/v1/teams/chats/#{owner_chat.id}/messages", headers: headers, as: :json

      expect(json['messages'].first).to include('id' => '2', 'type' => 'message', 'from_me' => false)
      expect(json['messages'].first['body_html']).to include('Corpo secreto')
      expect(json['next_page_token']).to be_present
      expect(json['next_page_token']).not_to include('skiptoken')
      expect(owner_chat.reload.attributes.values.join).not_to include('Corpo secreto')

      get "/api/v1/teams/chats/#{owner_chat.id}/messages", params: { page_token: json['next_page_token'] }, headers: headers
      expect(json['messages'].first['id']).to eq('1')
      expect(json['next_page_token']).to be_nil
    end

    it 'rejects a page token of another chat or user, and a tampered one' do
      other_chat = create(:teams_chat, user: owner)
      stub_request(:get, messages_url).with(query: first_page_query)
                                      .to_return(graph_json({ 'value' => [], '@odata.nextLink' => "#{messages_url}?$skiptoken=x" }))
      get "/api/v1/teams/chats/#{owner_chat.id}/messages", headers: headers, as: :json
      token = json['next_page_token']

      get "/api/v1/teams/chats/#{other_chat.id}/messages", params: { page_token: token }, headers: headers
      expect(response).to have_http_status(:bad_request)
      get "/api/v1/teams/chats/#{owner_chat.id}/messages", params: { page_token: "#{token}x" }, headers: headers
      expect(response).to have_http_status(:bad_request)
    end

    it 'answers a slow Graph with a clear timeout and a missing consent with permission' do
      stub_request(:get, messages_url).with(query: first_page_query).to_timeout
      get "/api/v1/teams/chats/#{owner_chat.id}/messages", headers: headers, as: :json
      expect(response).to have_http_status(:gateway_timeout)
      expect(json).to eq('error' => 'graph_timeout')

      stub_request(:get, messages_url).with(query: first_page_query).to_return(graph_json({}, status: 403))
      get "/api/v1/teams/chats/#{owner_chat.id}/messages", headers: headers, as: :json
      expect(response).to have_http_status(:forbidden)
      expect(json).to eq('error' => 'permission')
    end

    it 'confirms an uncertain send when my message shows up' do
      outgoing = create(:teams_outgoing_message, user: owner, teams_chat: owner_chat, status: :uncertain,
                                                 content_digest: TeamsOutgoingMessage.digest('Enviada'))
      stub_request(:get, messages_url).with(query: first_page_query)
                                      .to_return(graph_json({ value: [graph_message('5', 'Enviada', from: 'me-id')] }))

      get "/api/v1/teams/chats/#{owner_chat.id}/messages", headers: headers, as: :json

      expect(outgoing.reload).to have_attributes(status: 'sent', graph_id: '5')
      expect(json['outgoing']).to eq([])
    end
  end

  describe 'sending' do
    let(:post_url) { "#{graph}/chats/19:one@thread.v2/messages" }
    let(:client_ref) { SecureRandom.uuid }

    def send_message(text = 'Olá')
      post "/api/v1/teams/chats/#{owner_chat.id}/messages", params: { client_ref: client_ref, text: text }, headers: headers, as: :json
    end

    it 'sends once per client_ref' do
      post_request = stub_request(:post, post_url).to_return(graph_json({ id: '10', createdDateTime: Time.current.iso8601 }, status: 201))

      send_message
      expect(response).to have_http_status(:created)
      expect(json).to include('client_ref' => client_ref, 'status' => 'sent', 'message_id' => '10', 'chat_id' => owner_chat.id)

      send_message
      expect(response).to have_http_status(:created)
      expect(post_request).to have_been_made.once
    end

    it 'answers 202 when the outcome is uncertain and lets the user dismiss it' do
      stub_request(:post, post_url).to_timeout

      send_message
      expect(response).to have_http_status(:accepted)
      expect(json).to include('status' => 'uncertain', 'error_code' => 'timeout')

      delete "/api/v1/teams/outgoing_messages/#{client_ref}", headers: headers, as: :json
      expect(response).to have_http_status(:no_content)
      expect(owner.teams_outgoing_messages.count).to eq(0)
    end

    it 'answers 429 with Retry-After when Teams throttles and 422 on a missing permission' do
      stub_request(:post, post_url).to_return(graph_json({}, status: 429, headers: { 'Retry-After' => '30' }))
      send_message
      expect(response).to have_http_status(:too_many_requests)
      expect(response.headers['Retry-After']).to eq('30')

      stub_request(:post, post_url).to_return(graph_json({}, status: 403))
      post "/api/v1/teams/chats/#{owner_chat.id}/messages", params: { client_ref: SecureRandom.uuid, text: 'Olá' }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(json).to include('status' => 'failed', 'error_code' => 'permission')
    end

    it 'validates the input and rejects a reused client_ref' do
      stub_request(:post, post_url).to_return(graph_json({ id: '10' }, status: 201))
      post "/api/v1/teams/chats/#{owner_chat.id}/messages", params: { client_ref: 'x', text: 'Olá' }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(json).to eq('error' => 'invalid', 'field' => 'client_ref')

      send_message('Primeiro')
      send_message('Outro')
      expect(response).to have_http_status(:conflict)
    end

    it 'refuses to send on an expired connection and keeps sent rows' do
      owner_connection.update!(status: :expired)
      send_message
      expect(response).to have_http_status(:conflict)
      expect(json).to eq('error' => 'connection_expired')

      sent = create(:teams_outgoing_message, user: owner, teams_chat: owner_chat, status: :sent)
      delete "/api/v1/teams/outgoing_messages/#{sent.client_ref}", headers: headers, as: :json
      expect(response).to have_http_status(:not_found)
    end
  end

  describe 'inline images' do
    let(:hosted_path) { '/chats/19:one@thread.v2/messages/1700000000001/hostedContents/aWQ9eF8w/$value' }

    def token_for(user, chat_id = '19:one@thread.v2')
      MicrosoftTeams::HostedContent.token_for(user, chat_id, '1700000000001', 'aWQ9eF8w')
    end

    it 'proxies a hosted image of the own chat with a locked-down response' do
      stub_request(:get, "#{graph}#{hosted_path}").with(headers: bearer('owner-token'))
                                                  .to_return(status: 200, body: 'PNGDATA', headers: { 'Content-Type' => 'image/png' })

      get '/api/v1/teams/hosted_content', params: { token: token_for(owner) }, headers: headers

      expect(response).to have_http_status(:ok)
      expect(response.body).to eq('PNGDATA')
      expect(response.headers['Content-Security-Policy']).to eq("default-src 'none'; sandbox")
    end

    it "refuses another user's token, a chat the user does not have and non-image content" do
      create(:personal_teams_connection, user: intruder)
      get '/api/v1/teams/hosted_content', params: { token: token_for(owner) }, headers: intruder.create_new_auth_token
      expect(response).to have_http_status(:not_found)

      get '/api/v1/teams/hosted_content', params: { token: token_for(owner, '19:not-mine@thread.v2') }, headers: headers
      expect(response).to have_http_status(:not_found)

      stub_request(:get, "#{graph}#{hosted_path}").to_return(status: 200, body: '<html>', headers: { 'Content-Type' => 'text/html' })
      get '/api/v1/teams/hosted_content', params: { token: token_for(owner) }, headers: headers
      expect(response).to have_http_status(:not_found)
    end
  end

  describe 'manual sync' do
    it 'enqueues one sync and throttles repeats' do
      expect do
        post '/api/v1/teams/sync', headers: headers, as: :json
      end.to have_enqueued_job(MicrosoftTeams::SyncConnectionJob).with(owner_connection.id)
      expect(response).to have_http_status(:accepted)

      post '/api/v1/teams/sync', headers: headers, as: :json
      expect(response).to have_http_status(:too_many_requests)
    end
  end
end
