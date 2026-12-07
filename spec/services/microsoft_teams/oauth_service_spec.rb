require 'rails_helper'

RSpec.describe MicrosoftTeams::OauthService do
  subject(:service) { described_class.new }

  let(:user) { create(:user) }
  let(:token_url) { 'https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/token' }

  before { stub_outlook_app_config }

  def query_of(url)
    Rack::Utils.parse_query(URI.parse(url).query)
  end

  describe '#authorization_for' do
    it 'asks for exactly Chat.Read, ChatMessage.Send, User.Read and offline_access with PKCE (S256)' do
      result = service.authorization_for(user)
      query = query_of(result[:url])

      expect(result[:url]).to start_with('https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/authorize')
      expect(query).to include('response_type' => 'code', 'code_challenge_method' => 'S256', 'client_id' => 'app-id')
      expect(query['scope'].split).to contain_exactly(
        'https://graph.microsoft.com/Chat.Read', 'https://graph.microsoft.com/ChatMessage.Send',
        'https://graph.microsoft.com/User.Read', 'offline_access'
      )
      expect(query['redirect_uri']).to end_with('/microsoft/teams/callback')
      expect(query['code_challenge']).to match(/\A[A-Za-z0-9_-]{43}\z/)
    end
  end

  describe '#consume_state!' do
    let(:authorization) { service.authorization_for(user) }
    let(:state) { query_of(authorization[:url])['state'] }

    it 'returns the user and a verifier that matches the code challenge, only once' do
      challenge = query_of(authorization[:url])['code_challenge']
      found_user, verifier = service.consume_state!(state, authorization[:nonce])

      expect(found_user).to eq(user)
      expect(Base64.urlsafe_encode64(Digest::SHA256.digest(verifier), padding: false)).to eq(challenge)
      expect { service.consume_state!(state, authorization[:nonce]) }.to raise_error(described_class::InvalidState)
    end

    it 'rejects a state without the browser nonce, tampered or expired' do
      expect { service.consume_state!(state, 'another-browser') }.to raise_error(described_class::InvalidState)
      expect { service.consume_state!("#{state}x", authorization[:nonce]) }.to raise_error(described_class::InvalidState)
      travel 11.minutes do
        expect { service.consume_state!(state, authorization[:nonce]) }.to raise_error(described_class::InvalidState)
      end
    end

    it 'does not accept a state issued by the Outlook mailbox flow' do
      outlook = OutlookMail::OauthService.new.authorization_for(user)
      outlook_state = query_of(outlook[:url])['state']

      expect { service.consume_state!(outlook_state, outlook[:nonce]) }.to raise_error(described_class::InvalidState)
    end
  end

  describe '#connect!' do
    let(:access_token) { JWT.encode({ 'tid' => 'tenant-test-id' }, nil, 'none') }

    before do
      stub_request(:get, "#{OutlookMailHelpers::GRAPH}/me").with(query: { '$select' => 'id,mail,userPrincipalName' })
                                                           .to_return(graph_json({ id: 'ms-user-1', mail: 'owner@example.test' }))
    end

    def stub_token(access: access_token)
      stub_request(:post, token_url)
        .with(body: hash_including('grant_type' => 'authorization_code', 'code' => 'the-code', 'code_verifier' => 'the-verifier'))
        .to_return(graph_json({ access_token: access, refresh_token: 'teams-refresh-1', expires_in: 3600,
                                scope: 'Chat.Read ChatMessage.Send User.Read', token_type: 'Bearer' }))
    end

    it 'stores a separate, encrypted Teams connection and leaves the Outlook connection untouched' do
      outlook = create(:personal_outlook_connection, user: user, access_token: 'outlook-token', refresh_token: 'outlook-refresh')
      stub_token

      connection = service.connect!(user, 'the-code', 'the-verifier')

      expect(connection).to be_a(PersonalTeamsConnection).and be_connected
      expect(connection).to have_attributes(email: 'owner@example.test', ms_user_id: 'ms-user-1', tenant_id: 'tenant-test-id')
      connection.reload
      expect(connection.read_attribute_before_type_cast('access_token')).not_to include(access_token)
      expect(connection.read_attribute_before_type_cast('refresh_token')).not_to include('teams-refresh-1')
      expect(outlook.reload).to have_attributes(access_token: 'outlook-token', refresh_token: 'outlook-refresh')
    end

    it 'drops the cached chats on reconnect, since it may be another Microsoft account' do
      create(:personal_teams_connection, user: user, status: :expired)
      chat = create(:teams_chat, user: user)
      create(:teams_outgoing_message, user: user, teams_chat: chat)
      stub_token

      expect { service.connect!(user, 'the-code', 'the-verifier') }.not_to change(PersonalTeamsConnection, :count)
      expect(user.reload.personal_teams_connection).to be_connected
      expect(user.teams_chats).to be_empty
      expect(user.teams_outgoing_messages).to be_empty
    end

    it 'refuses a token issued by another tenant' do
      stub_token(access: JWT.encode({ 'tid' => 'other-tenant' }, nil, 'none'))

      expect { service.connect!(user, 'the-code', 'the-verifier') }.to raise_error(described_class::TenantMismatch)
      expect(user.reload.personal_teams_connection).to be_nil
    end
  end
end
