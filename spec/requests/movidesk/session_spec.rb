require 'rails_helper'

RSpec.describe 'Movidesk session', type: :request do
  let(:account) { create(:account) }
  let(:user) { create(:user, account: account, role: :agent) }
  let(:session_path) { "/app/accounts/#{account.id}/movidesk/session" }
  let(:base_url) { 'https://tbatecnologia.movidesk.com' }
  let(:generate_token_url) { 'https://api.movidesk.com/public/v1/login/generateToken' }

  before do
    sign_in user
    allow(GlobalConfig).to receive(:get_value).and_call_original
    allow(GlobalConfig).to receive(:get_value).with('MOVIDESK_API_TOKEN').and_return('api-token')
  end

  it 'redirects to the access URL with the temporary token and ticket target' do
    stub_request(:get, generate_token_url)
      .with(query: { token: 'api-token', username: user.email })
      .to_return(status: 200, body: { token: 'temporary-token' }.to_json,
                 headers: { 'Content-Type' => 'application/json' })

    get session_path, params: { ticket: 'MD-100' }

    expect(response).to have_http_status(:found)
    uri = URI.parse(response.location)
    expect("#{uri.scheme}://#{uri.host}#{uri.path}").to eq("#{base_url}/ExternalLoginToken/AccessUrl")
    expect(Rack::Utils.parse_query(uri.query)).to include(
      'loginToken' => 'temporary-token',
      'url' => '/Ticket/Edit/MD-100'
    )
    expect(response.headers['Cache-Control']).to include('no-store')
    expect(response.headers['Referrer-Policy']).to eq('no-referrer')
    expect(response.location).not_to include('api-token')
  end

  it 'uses the root target when no ticket number is provided' do
    stub_request(:get, generate_token_url)
      .with(query: { token: 'api-token', username: user.email })
      .to_return(status: 200, body: { token: 'temporary-token' }.to_json,
                 headers: { 'Content-Type' => 'application/json' })

    get session_path

    query = Rack::Utils.parse_query(URI.parse(response.location).query)
    expect(query['url']).to eq('/')
  end

  it 'falls back to the normal login when the API token is not configured' do
    allow(GlobalConfig).to receive(:get_value).with('MOVIDESK_API_TOKEN').and_return(nil)

    get session_path, params: { ticket: 'MD-100' }

    expect(response).to have_http_status(:found)
    expect(response.location).to eq(base_url)
    expect(a_request(:get, generate_token_url)).not_to have_been_made
  end

  it 'falls back to the normal login when Movidesk returns an error' do
    stub_request(:get, generate_token_url)
      .with(query: { token: 'api-token', username: user.email })
      .to_return(status: 500, body: 'error')

    get session_path

    expect(response).to have_http_status(:found)
    expect(response.location).to eq(base_url)
  end

  it 'falls back to the normal login when the Movidesk request times out' do
    stub_request(:get, generate_token_url)
      .with(query: { token: 'api-token', username: user.email })
      .to_timeout

    get session_path

    expect(response).to have_http_status(:found)
    expect(response.location).to eq(base_url)
  end

  it 'uses MOVIDESK_BASE_URL for the access URL' do
    with_modified_env MOVIDESK_BASE_URL: 'https://custom.movidesk.example/' do
      stub_request(:get, generate_token_url)
        .with(query: { token: 'api-token', username: user.email })
        .to_return(status: 200, body: { token: 'temporary-token' }.to_json,
                   headers: { 'Content-Type' => 'application/json' })

      get session_path

      expect(response.location).to start_with('https://custom.movidesk.example/ExternalLoginToken/AccessUrl')
    end
  end

  context 'with the dashboard auth cookie' do
    before do
      sign_out user
      cookies['cw_d_session_info'] = user.create_new_auth_token.to_json
    end

    it 'authenticates the full-page request from the cookie' do
      stub_request(:get, generate_token_url)
        .with(query: { token: 'api-token', username: user.email })
        .to_return(status: 200, body: { token: 'temporary-token' }.to_json,
                   headers: { 'Content-Type' => 'application/json' })

      get session_path

      expect(response).to have_http_status(:found)
      expect(response.location).to start_with("#{base_url}/ExternalLoginToken/AccessUrl")
    end
  end

  it 'does not allow a user from another account' do
    other_account = create(:account)
    other_user = create(:user, account: other_account, role: :agent)
    sign_in other_user

    get session_path

    expect(response).to have_http_status(:not_found)
  end

  context 'without a signed-in user' do
    before { sign_out user }

    it 'returns unauthorized' do
      get session_path

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
