require 'rails_helper'

RSpec.describe 'Microsoft Teams OAuth callback', type: :request do
  let(:account) { create(:account) }
  let(:user) { create(:user, account: account) }
  let(:token_url) { 'https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/token' }

  before do
    stub_outlook_app_config
    stub_request(:post, token_url)
      .with(body: hash_including('code' => 'auth-code', 'code_verifier' => /\A[A-Za-z0-9_-]{43,128}\z/))
      .to_return(graph_json({ access_token: 'teams-access', refresh_token: 'teams-refresh', expires_in: 3600, token_type: 'Bearer' }))
    stub_request(:get, "#{OutlookMailHelpers::GRAPH}/me").with(query: { '$select' => 'id,mail,userPrincipalName' })
                                                         .to_return(graph_json({ id: 'ms-1', userPrincipalName: 'owner@example.test' }))
  end

  def start_flow
    post '/api/v1/teams/connection/authorize', headers: user.create_new_auth_token, as: :json
    Rack::Utils.parse_query(URI.parse(response.parsed_body['url']).query)['state']
  end

  it 'connects once with a single-use state, enqueues the first sync and returns to the Teams page' do
    state = start_flow

    expect { get '/microsoft/teams/callback', params: { code: 'auth-code', state: state } }
      .to have_enqueued_job(MicrosoftTeams::SyncConnectionJob)
    expect(response).to redirect_to(%r{/app/accounts/#{account.id}/teams\?teams=connected\z})
    expect(user.reload.personal_teams_connection).to have_attributes(email: 'owner@example.test', ms_user_id: 'ms-1', status: 'connected')
    expect(user.personal_outlook_connection).to be_nil

    get '/microsoft/teams/callback', params: { code: 'auth-code', state: state }
    expect(a_request(:post, token_url)).to have_been_made.once
  end

  it 'reports a denied consent without connecting' do
    state = start_flow

    get '/microsoft/teams/callback', params: { error: 'access_denied', state: state }

    expect(response).to redirect_to(/teams\?teams=denied\z/)
    expect(user.reload.personal_teams_connection).to be_nil
  end

  it 'rejects a state replayed in another browser, a forged state and the Outlook callback' do
    state = start_flow
    cookies.delete('microsoft_teams_oauth_nonce')
    get '/microsoft/teams/callback', params: { code: 'auth-code', state: state }
    expect(response).to redirect_to(%r{/app\z})

    state = start_flow
    get '/microsoft/outlook/callback', params: { code: 'auth-code', state: state }
    get '/microsoft/teams/callback', params: { code: 'auth-code', state: 'forged' }

    expect(a_request(:post, token_url)).not_to have_been_made
    expect(user.reload.personal_teams_connection).to be_nil
  end
end
