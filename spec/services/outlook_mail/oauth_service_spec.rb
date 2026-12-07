require 'rails_helper'

RSpec.describe OutlookMail::OauthService do
  subject(:service) { described_class.new }

  let(:user) { create(:user) }
  let(:token_url) { 'https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/token' }

  before { stub_outlook_app_config }

  def query_of(url)
    Rack::Utils.parse_query(URI.parse(url).query)
  end

  describe '#authorization_for' do
    it 'builds an authorization code + PKCE (S256) request with the delegated Graph scopes' do
      result = service.authorization_for(user)
      query = query_of(result[:url])

      expect(result[:url]).to start_with('https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/authorize')
      expect(query).to include('response_type' => 'code', 'code_challenge_method' => 'S256', 'client_id' => 'app-id')
      expect(query['scope'].split).to contain_exactly(
        'https://graph.microsoft.com/Mail.ReadWrite', 'https://graph.microsoft.com/Mail.Send',
        'https://graph.microsoft.com/User.Read', 'offline_access'
      )
      expect(query['code_challenge']).to match(/\A[A-Za-z0-9_-]{43}\z/)
      expect(query['state']).to be_present
      expect(result[:nonce]).to be_present
    end
  end

  describe '#consume_state!' do
    let(:authorization) { service.authorization_for(user) }
    let(:state) { query_of(authorization[:url])['state'] }

    it 'returns the user and a verifier that matches the code challenge' do
      challenge = query_of(authorization[:url])['code_challenge']
      found_user, verifier = service.consume_state!(state, authorization[:nonce])

      expect(found_user).to eq(user)
      expect(Base64.urlsafe_encode64(Digest::SHA256.digest(verifier), padding: false)).to eq(challenge)
    end

    it 'accepts a state only once' do
      service.consume_state!(state, authorization[:nonce])

      expect { service.consume_state!(state, authorization[:nonce]) }.to raise_error(described_class::InvalidState)
    end

    it 'rejects a state without the nonce of the browser that started the flow' do
      expect { service.consume_state!(state, nil) }.to raise_error(described_class::InvalidState)
      expect { service.consume_state!(state, 'another-browser') }.to raise_error(described_class::InvalidState)
    end

    it 'rejects a tampered state' do
      expect { service.consume_state!("#{state}x", authorization[:nonce]) }.to raise_error(described_class::InvalidState)
    end

    it 'rejects an expired state' do
      authorization
      travel 11.minutes do
        expect { service.consume_state!(state, authorization[:nonce]) }.to raise_error(described_class::InvalidState)
      end
    end
  end

  describe '#connect!' do
    let(:access_token) { JWT.encode({ 'tid' => 'tenant-test-id' }, nil, 'none') }

    before do
      stub_request(:get, "#{OutlookMailHelpers::GRAPH}/me").with(query: { '$select' => 'mail,userPrincipalName' })
                                                           .to_return(graph_json({ mail: 'owner@example.test' }))
    end

    def stub_token(access: access_token)
      stub_request(:post, token_url)
        .with(body: hash_including('grant_type' => 'authorization_code', 'code' => 'the-code', 'code_verifier' => 'the-verifier'))
        .to_return(graph_json({ access_token: access, refresh_token: 'refresh-1', expires_in: 3600,
                                scope: 'Mail.ReadWrite Mail.Send User.Read', token_type: 'Bearer' }))
    end

    it 'exchanges the code with the PKCE verifier and stores encrypted tokens' do
      stub_token
      connection = service.connect!(user, 'the-code', 'the-verifier')

      expect(connection).to be_connected
      expect(connection.email).to eq('owner@example.test')
      expect(connection.tenant_id).to eq('tenant-test-id')
      expect(connection.access_token).to eq(access_token)
      connection.reload
      expect(connection.read_attribute_before_type_cast('access_token')).not_to include(access_token)
      expect(connection.read_attribute_before_type_cast('refresh_token')).not_to include('refresh-1')
    end

    it 'replaces the previous connection and clears the cache on reconnect' do
      create(:personal_outlook_connection, user: user, status: :expired)
      create(:outlook_mail_item, user: user)
      stub_token

      expect { service.connect!(user, 'the-code', 'the-verifier') }.not_to change(PersonalOutlookConnection, :count)
      expect(user.reload.personal_outlook_connection).to be_connected
      expect(user.outlook_mail_items).to be_empty
    end

    it 'refuses a token issued by another tenant' do
      stub_token(access: JWT.encode({ 'tid' => 'other-tenant' }, nil, 'none'))

      expect { service.connect!(user, 'the-code', 'the-verifier') }.to raise_error(described_class::TenantMismatch)
      expect(user.reload.personal_outlook_connection).to be_nil
    end
  end
end
