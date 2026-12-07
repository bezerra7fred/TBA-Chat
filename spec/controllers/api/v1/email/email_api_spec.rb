require 'rails_helper'

RSpec.describe 'Personal e-mail API', type: :request do
  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:account) { create(:account) }
  let(:owner) { create(:user, account: account, role: :agent) }
  let(:intruder) { create(:user, account: account, role: :administrator) }
  let!(:owner_connection) { create(:personal_outlook_connection, user: owner, access_token: 'owner-token') }
  let(:headers) { owner.create_new_auth_token }

  def json
    response.parsed_body
  end

  describe 'authentication and isolation' do
    it 'requires a signed-in user' do
      get '/api/v1/email/messages', as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'answers 404 to a user without a connection instead of reaching any mailbox' do
      create(:outlook_mail_item, user: owner, graph_id: 'AAMkOwner')

      %w[/api/v1/email/messages /api/v1/email/folders /api/v1/email/messages/AAMkOwner
         /api/v1/email/messages/AAMkOwner/attachments/AAMkAtt].each do |path|
        get path, headers: intruder.create_new_auth_token, as: :json
        expect(response).to have_http_status(:not_found), path
      end
      expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
    end

    it "uses the caller's own token, so another user's message id is a 404" do
      create(:personal_outlook_connection, user: intruder, access_token: 'intruder-token')
      stub_request(:get, %r{#{graph}/me/messages/AAMkOwner}).with(headers: bearer('intruder-token'))
                                                            .to_return(graph_json({ error: { code: 'ErrorItemNotFound' } }, status: 404))

      get '/api/v1/email/messages/AAMkOwner', headers: intruder.create_new_auth_token, as: :json
      expect(response).to have_http_status(:not_found)

      get '/api/v1/email/messages/AAMkOwner/attachments/AAMkAtt', headers: intruder.create_new_auth_token, as: :json
      expect(response).to have_http_status(:not_found)
      expect(a_request(:any, /graph.microsoft.com/).with(headers: bearer('owner-token'))).not_to have_been_made
    end

    it "never lists another user's cached messages" do
      create(:personal_outlook_connection, user: intruder)
      create(:outlook_mail_item, user: owner, subject: 'Contrato sigiloso')

      get '/api/v1/email/messages', headers: intruder.create_new_auth_token, as: :json

      expect(json['messages']).to eq([])
      expect(response.body).not_to include('Contrato sigiloso')
    end

    it 'ignores user ids and addresses sent by the client' do
      create(:personal_outlook_connection, user: intruder)
      create(:outlook_mail_item, user: owner, subject: 'Contrato sigiloso')

      get '/api/v1/email/messages', params: { user_id: owner.id, email: owner_connection.email },
                                    headers: intruder.create_new_auth_token

      expect(response.body).not_to include('Contrato sigiloso')
    end

    it 'refuses API access tokens' do
      get '/api/v1/email/messages', headers: { api_access_token: owner.access_token.token }, as: :json

      expect(response).to have_http_status(:not_found)
    end

    it 'refuses super admin impersonation sessions' do
      token = owner.create_token(impersonation: true, impersonated_by: 1)
      owner.save!

      get '/api/v1/email/messages', headers: owner.build_auth_headers(token.token, token.client), as: :json

      expect(response).to have_http_status(:not_found)
    end

    it "refuses another user's image proxy token" do
      create(:personal_outlook_connection, user: intruder)
      token = OutlookMail::ImageProxy.token_for(owner, 'https://cdn.example.test/a.png')

      get '/api/v1/email/image', params: { token: token }, headers: intruder.create_new_auth_token

      expect(response).to have_http_status(:not_found)
      expect(a_request(:any, /cdn.example.test/)).not_to have_been_made
    end
  end

  describe 'connection' do
    before { stub_outlook_app_config }

    it 'reports the status without tokens' do
      get '/api/v1/email/connection', headers: headers, as: :json

      expect(json).to include('connected' => true, 'status' => 'connected', 'email' => owner_connection.email, 'configured' => true)
      expect(response.body).not_to include('owner-token')
      expect(response.body).not_to include(owner_connection.refresh_token)
    end

    it 'starts the OAuth flow and binds it to the browser with a cookie' do
      post '/api/v1/email/connection/authorize', headers: headers, as: :json

      expect(response).to have_http_status(:ok)
      expect(json['url']).to include('code_challenge_method=S256')
      expect(response.headers['Set-Cookie'].to_s).to include('outlook_mail_oauth_nonce')
      expect(response.headers['Set-Cookie'].to_s).to match(/httponly/i)
    end

    it 'deletes the tokens and the cache on disconnect' do
      create(:outlook_mail_item, user: owner)
      owner.outlook_sync_states.create!(folder: 'inbox', unread_count: 4)

      delete '/api/v1/email/connection', headers: headers, as: :json

      expect(response).to have_http_status(:no_content)
      expect(PersonalOutlookConnection.where(user: owner)).to be_empty
      expect(owner.outlook_mail_items.reload).to be_empty
      expect(owner.outlook_sync_states.reload).to be_empty
    end
  end

  describe 'OAuth callback' do
    let(:token_url) { 'https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/token' }

    before do
      stub_outlook_app_config
      owner_connection.destroy!
      stub_request(:post, token_url)
        .with(body: hash_including('code' => 'auth-code', 'code_verifier' => /\A[A-Za-z0-9_-]{43,128}\z/))
        .to_return(graph_json({ access_token: 'fresh-access', refresh_token: 'fresh-refresh', expires_in: 3600, token_type: 'Bearer' }))
      stub_request(:get, "#{graph}/me").with(query: { '$select' => 'mail,userPrincipalName' })
                                       .to_return(graph_json({ userPrincipalName: 'owner@example.test' }))
    end

    def start_flow
      post '/api/v1/email/connection/authorize', headers: headers, as: :json
      Rack::Utils.parse_query(URI.parse(json['url']).query)['state']
    end

    it 'connects with a valid, single-use state from the same browser' do
      state = start_flow

      get '/microsoft/outlook/callback', params: { code: 'auth-code', state: state }

      expect(response).to redirect_to(%r{/app/accounts/#{account.id}/email\?outlook=connected})
      expect(owner.reload.personal_outlook_connection).to have_attributes(email: 'owner@example.test', status: 'connected')
      expect(owner.personal_outlook_connection.access_token).to eq('fresh-access')

      get '/microsoft/outlook/callback', params: { code: 'auth-code', state: state }
      expect(a_request(:post, token_url)).to have_been_made.once
    end

    it 'rejects a state replayed in a browser that did not start the flow' do
      state = start_flow
      cookies.delete('outlook_mail_oauth_nonce')

      get '/microsoft/outlook/callback', params: { code: 'auth-code', state: state }

      expect(a_request(:post, token_url)).not_to have_been_made
      expect(owner.reload.personal_outlook_connection).to be_nil
    end

    it 'rejects a forged state' do
      start_flow

      get '/microsoft/outlook/callback', params: { code: 'auth-code', state: 'forged' }

      expect(a_request(:post, token_url)).not_to have_been_made
    end
  end

  describe 'messages' do
    it 'lists cached messages with a keyset cursor' do
      items = Array.new(27) { |index| create(:outlook_mail_item, user: owner, received_at: index.minutes.ago) }

      get '/api/v1/email/messages', headers: headers, as: :json
      expect(json['messages'].size).to eq(25)
      expect(json['messages'].first['id']).to eq(items.first.graph_id)

      get '/api/v1/email/messages', params: { cursor: json['next_cursor'] }, headers: headers
      expect(json['messages'].pluck('id')).to eq(items.last(2).map(&:graph_id))
      expect(json['next_cursor']).to be_nil
    end

    it 'rejects unknown folders' do
      get '/api/v1/email/messages', params: { folder: 'archive' }, headers: headers

      expect(response).to have_http_status(:bad_request)
    end

    it 'searches through Graph without persisting results' do
      stub_request(:get, "#{graph}/me/mailFolders/inbox/messages").with(query: hash_including('$search' => '"boleto vencido"'))
                                                                  .to_return(graph_json({ value: [{ id: 'AAMkS1', subject: 'Boleto' }] }))

      get '/api/v1/email/messages', params: { q: 'boleto "vencido' }, headers: headers

      expect(json['messages'].pluck('id')).to eq(['AAMkS1'])
      expect(OutlookMailItem.where(graph_id: 'AAMkS1')).to be_empty
    end

    describe 'search cursor' do
      let(:next_link) { "#{graph}/me/mailFolders/inbox/messages?$search=%22cliente@example.test%22&$skiptoken=page-2" }

      before do
        first_page = { value: [{ id: 'AAMkS1' }], '@odata.nextLink': next_link }
        stub_request(:get, "#{graph}/me/mailFolders/inbox/messages").with(query: hash_including('$search' => '"cliente@example.test"'))
                                                                    .to_return(graph_json(first_page))
        stub_request(:get, next_link).to_return(graph_json({ value: [{ id: 'AAMkS2' }] }))
      end

      def first_search_cursor
        get '/api/v1/email/messages', params: { q: 'cliente@example.test' }, headers: headers
        json['search_cursor']
      end

      it 'is encrypted, so neither the term nor the Graph link is readable' do
        cursor = first_search_cursor
        decoded = cursor.split('--').map { |part| Base64.decode64(part) }.join

        expect(cursor).to be_present
        expect("#{cursor}#{decoded}").not_to include('cliente')
        expect("#{cursor}#{decoded}").not_to include('graph.microsoft.com')
      end

      it 'follows the next page' do
        cursor = first_search_cursor
        get '/api/v1/email/messages', params: { search_cursor: cursor }, headers: headers

        expect(response).to have_http_status(:ok)
        expect(json['messages'].pluck('id')).to eq(['AAMkS2'])
      end

      it 'rejects tampered, foreign and expired cursors' do
        cursor = first_search_cursor
        create(:personal_outlook_connection, user: intruder)

        get '/api/v1/email/messages', params: { search_cursor: "#{cursor}x" }, headers: headers
        expect(response).to have_http_status(:bad_request)

        get '/api/v1/email/messages', params: { search_cursor: cursor }, headers: intruder.create_new_auth_token
        expect(response).to have_http_status(:bad_request)

        travel(Api::V1::Email::MessagesController::SEARCH_CURSOR_TTL + 1.minute) do
          get '/api/v1/email/messages', params: { search_cursor: cursor }, headers: headers
          expect(response).to have_http_status(:bad_request)
        end
        expect(a_request(:get, next_link)).not_to have_been_made
      end

      it 'is filtered from request logs' do
        filter = ActiveSupport::ParameterFilter.new(Rails.application.config.filter_parameters)

        expect(filter.filter('search_cursor' => 'abc', 'q' => 'cliente@example.test'))
          .to eq('search_cursor' => '[FILTERED]', 'q' => '[FILTERED]')
      end
    end

    it 'returns the sanitized body read live from Graph' do
      stub_request(:get, "#{graph}/me/messages/AAMkR1").with(query: hash_including({}))
                                                       .to_return(graph_json({ id: 'AAMkR1', subject: 'Oi',
                                                                               body: { content: '<p>Oi</p><script>alert(1)</script>' } }))
      stub_request(:get, "#{graph}/me/messages/AAMkR1/attachments").with(query: hash_including({}))
                                                                   .to_return(graph_json({ value: [{ id: 'AAMkAt1', name: 'a.pdf', size: 10 }] }))

      get '/api/v1/email/messages/AAMkR1', headers: headers, as: :json

      expect(json['body_html']).to include('<p>Oi</p>')
      expect(json['body_html']).not_to include('script')
      expect(json['attachments'].first).to include('id' => 'AAMkAt1', 'name' => 'a.pdf')
    end

    it 'marks a message as read and updates the cache and the badge counter' do
      create(:outlook_mail_item, user: owner, graph_id: 'AAMkU1', is_read: false)
      owner.outlook_sync_states.create!(folder: 'inbox', unread_count: 2)
      stub_request(:patch, "#{graph}/me/messages/AAMkU1").with(body: { isRead: true }.to_json).to_return(graph_json({}))

      patch '/api/v1/email/messages/AAMkU1', params: { is_read: true }, headers: headers, as: :json

      expect(response).to have_http_status(:ok)
      expect(owner.outlook_mail_items.find_by(graph_id: 'AAMkU1').is_read).to be(true)
      get '/api/v1/email/unread_count', headers: headers, as: :json
      expect(json).to include('connected' => true, 'unread_count' => 1)
    end

    it 'sends a new message as plain text' do
      stub_request(:post, "#{graph}/me/sendMail").to_return(status: 202, body: '')

      post '/api/v1/email/messages', params: { to: ['cliente@example.test'], subject: 'Proposta', body: '<b>texto</b>' },
                                     headers: headers, as: :json

      expect(response).to have_http_status(:accepted)
      sent = a_request(:post, "#{graph}/me/sendMail").with do |request|
        payload = JSON.parse(request.body)['message']
        payload['body'] == { 'contentType' => 'Text', 'content' => '<b>texto</b>' } &&
          payload['toRecipients'] == [{ 'emailAddress' => { 'address' => 'cliente@example.test' } }]
      end
      expect(sent).to have_been_made
    end

    it 'validates recipients before calling Graph' do
      post '/api/v1/email/messages', params: { to: ['not-an-address'], subject: 'x', body: 'y' }, headers: headers, as: :json

      expect(response).to have_http_status(:unprocessable_content)
      expect(json['field']).to eq('to')
      expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
    end

    it 'replies, replies to all and forwards through Graph actions' do
      %w[reply replyAll forward].each do |action|
        stub_request(:post, "#{graph}/me/messages/AAMkM1/#{action}").to_return(status: 202, body: '')
      end

      post '/api/v1/email/messages/AAMkM1/reply', params: { body: 'Obrigado' }, headers: headers, as: :json
      expect(response).to have_http_status(:accepted)
      post '/api/v1/email/messages/AAMkM1/reply_all', params: { body: 'Obrigado' }, headers: headers, as: :json
      expect(response).to have_http_status(:accepted)
      post '/api/v1/email/messages/AAMkM1/forward', params: { to: ['x@example.test'], body: 'Segue' }, headers: headers, as: :json
      expect(response).to have_http_status(:accepted)
    end

    it 'passes Graph throttling to the client with Retry-After' do
      stub_request(:get, %r{#{graph}/me/messages/AAMkT1}).to_return(graph_json({}, status: 429, headers: { 'Retry-After' => '7' }))

      get '/api/v1/email/messages/AAMkT1', headers: headers, as: :json

      expect(response).to have_http_status(:too_many_requests)
      expect(response.headers['Retry-After']).to eq('7')
    end

    it 'answers 409 when the connection expired' do
      owner_connection.update!(status: :expired)

      get '/api/v1/email/messages/AAMkX1', headers: headers, as: :json

      expect(response).to have_http_status(:conflict)
      expect(json['error']).to eq('connection_expired')
    end
  end

  describe 'attachments' do
    let(:path) { "#{graph}/me/messages/AAMkM1/attachments/AAMkA1" }

    it 'downloads a file attachment as an attachment with a validated type' do
      stub_request(:get, path).with(query: hash_including({}))
                              .to_return(graph_json({ '@odata.type': '#microsoft.graph.fileAttachment', name: 'pagina.html', size: 30 }))
      stub_request(:get, "#{path}/$value").to_return(status: 200, body: '<html><script>alert(1)</script></html>')

      get '/api/v1/email/messages/AAMkM1/attachments/AAMkA1', headers: headers

      expect(response).to have_http_status(:ok)
      expect(response.headers['Content-Disposition']).to start_with('attachment')
      expect(response.media_type).to eq('application/octet-stream')
      expect(response.headers['X-Content-Type-Options']).to eq('nosniff')
    end

    it 'refuses attachments over 25 MB before downloading them' do
      stub_request(:get, path).with(query: hash_including({}))
                              .to_return(graph_json({ '@odata.type': '#microsoft.graph.fileAttachment', name: 'big.zip', size: 26.megabytes }))

      get '/api/v1/email/messages/AAMkM1/attachments/AAMkA1', headers: headers

      expect(response).to have_http_status(:content_too_large)
      expect(a_request(:get, "#{path}/$value")).not_to have_been_made
    end

    it 'does not serve item or reference attachments' do
      stub_request(:get, path).with(query: hash_including({}))
                              .to_return(graph_json({ '@odata.type': '#microsoft.graph.itemAttachment', name: 'msg', size: 10 }))

      get '/api/v1/email/messages/AAMkM1/attachments/AAMkA1', headers: headers

      expect(response).to have_http_status(:not_found)
    end
  end

  describe 'sync' do
    it 'enqueues a sync and throttles manual refreshes to one per 30 seconds' do
      Redis::Alfred.delete(format(Api::V1::Email::SyncsController::MANUAL_SYNC_KEY, user_id: owner.id))

      expect { post '/api/v1/email/sync', headers: headers, as: :json }.to have_enqueued_job(OutlookMail::SyncConnectionJob)
      expect(response).to have_http_status(:accepted)

      post '/api/v1/email/sync', headers: headers, as: :json
      expect(response).to have_http_status(:too_many_requests)
      expect(response.headers['Retry-After']).to eq('30')
    ensure
      Redis::Alfred.delete(format(Api::V1::Email::SyncsController::MANUAL_SYNC_KEY, user_id: owner.id))
    end
  end

  describe 'unread count' do
    it 'answers without a connection so the badge can poll' do
      get '/api/v1/email/unread_count', headers: intruder.create_new_auth_token, as: :json

      expect(json).to eq('connected' => false, 'unread_count' => 0)
    end
  end
end
