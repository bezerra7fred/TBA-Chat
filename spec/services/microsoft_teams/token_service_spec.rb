require 'rails_helper'

RSpec.describe MicrosoftTeams::TokenService do
  let(:token_url) { 'https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/token' }
  let(:connection) do
    create(:personal_teams_connection, access_token: 'old-token', refresh_token: 'teams-refresh', access_token_expires_at: 1.minute.from_now)
  end

  before { stub_outlook_app_config }

  it 'returns a fresh token without refreshing' do
    connection.update!(access_token_expires_at: 1.hour.from_now)

    expect(described_class.new(connection).access_token).to eq('old-token')
    expect(a_request(:post, token_url)).not_to have_been_made
  end

  it 'refreshes with the Teams scopes only' do
    refresh = stub_request(:post, token_url)
              .with(body: hash_including('grant_type' => 'refresh_token', 'refresh_token' => 'teams-refresh'))
              .to_return(graph_json({ access_token: 'new-token', refresh_token: 'teams-refresh-2', expires_in: 3600, token_type: 'Bearer' }))

    expect(described_class.new(connection).access_token).to eq('new-token')
    expect(refresh).to have_been_made.once
    teams_scopes = ->(request) { Rack::Utils.parse_query(request.body)['scope'].split.sort == MicrosoftTeams::OauthService::SCOPES.sort }
    expect(a_request(:post, token_url).with(&teams_scopes)).to have_been_made
    expect(connection.reload.refresh_token).to eq('teams-refresh-2')
  end

  it 'expires the Teams connection on invalid_grant and leaves the Outlook connection alone' do
    outlook = create(:personal_outlook_connection, user: connection.user)
    stub_request(:post, token_url).to_return(graph_json({ error: 'invalid_grant' }, status: 400))

    expect { described_class.new(connection).access_token }.to raise_error(described_class::ConnectionExpired)
    expect(connection.reload).to be_expired
    expect(connection.access_token).to be_nil
    expect(outlook.reload).to be_connected
  end

  it 'marks other refresh failures as errors' do
    stub_request(:post, token_url).to_return(graph_json({ error: 'temporarily_unavailable' }, status: 500))

    expect { described_class.new(connection).access_token }.to raise_error(described_class::RefreshFailed)
    expect(connection.reload).to have_attributes(status: 'error', last_error_code: 'refresh_failed')
  end
end
