require 'rails_helper'

RSpec.describe 'Movidesk session', type: :request do
  let(:account) { create(:account) }
  let(:user) { create(:user, account: account, role: :agent) }
  let(:session_path) { "/app/accounts/#{account.id}/movidesk/session" }
  let(:base_url) { 'https://tbatecnologia.movidesk.com' }
  let(:generate_token_url) { 'https://api.movidesk.com/public/v1/login/generateToken' }

  around do |example|
    with_modified_env(MOVIDESK_ACCOUNT_ID: account.id.to_s) { example.run }
  end

  before do |example|
    sign_in user unless example.metadata[:skip_sign_in]
    allow(GlobalConfig).to receive(:get_value).and_call_original
    allow(GlobalConfig).to receive(:get_value).with('MOVIDESK_API_TOKEN').and_return('api-token')
  end

  def stub_generate_token(token = 'temporary-token')
    stub_request(:get, generate_token_url)
      .with(query: { token: 'api-token', username: user.email })
      .to_return(status: 200, body: { token: token }.to_json,
                 headers: { 'Content-Type' => 'application/json' })
  end

  it 'redirects to the access URL with the temporary token and ticket target' do
    stub_generate_token

    get session_path, params: { ticket: '12345' }

    expect(response).to have_http_status(:found)
    uri = URI.parse(response.location)
    expect("#{uri.scheme}://#{uri.host}#{uri.path}").to eq("#{base_url}/ExternalLoginToken/AccessUrl")
    expect(Rack::Utils.parse_query(uri.query)).to include(
      'loginToken' => 'temporary-token',
      'url' => '/Ticket/Edit/12345'
    )
    expect(response.headers['Cache-Control']).to include('no-store')
    expect(response.headers['Referrer-Policy']).to eq('no-referrer')
    expect(response.location).not_to include('api-token')
  end

  it 'uses the root target when no ticket number is provided' do
    stub_generate_token

    get session_path

    query = Rack::Utils.parse_query(URI.parse(response.location).query)
    expect(query['url']).to eq('/')
  end

  it 'uses the root target when the ticket is not a valid number' do
    stub_generate_token

    ['MD-100', '12345678901', '12/34'].each do |ticket|
      get session_path, params: { ticket: ticket }

      query = Rack::Utils.parse_query(URI.parse(response.location).query)
      expect(query['url']).to eq('/')
    end
  end

  it 'falls back to the normal login when the API token is not configured' do
    allow(GlobalConfig).to receive(:get_value).with('MOVIDESK_API_TOKEN').and_return(nil)

    get session_path, params: { ticket: '12345' }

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
      stub_generate_token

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
      stub_generate_token

      get session_path

      expect(response).to have_http_status(:found)
      expect(response.location).to start_with("#{base_url}/ExternalLoginToken/AccessUrl")
    end
  end

  context 'with the account restriction' do
    it 'does not allow a user from another account' do
      other_account = create(:account)
      other_user = create(:user, account: other_account, role: :agent)
      sign_in other_user

      get session_path

      expect(response).to have_http_status(:not_found)
    end

    it 'does not allow a member of another account even with the same e-mail' do
      other_account = create(:account)
      create(:account_user, account: other_account, user: user, role: :agent)

      get "/app/accounts/#{other_account.id}/movidesk/session"

      expect(response).to have_http_status(:not_found)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end

    it 'returns not found when the configured account differs from the requested one' do
      other_account = create(:account)

      with_modified_env(MOVIDESK_ACCOUNT_ID: other_account.id.to_s) do
        get session_path
      end

      expect(response).to have_http_status(:not_found)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end

    it 'falls back to the normal login when MOVIDESK_ACCOUNT_ID is missing' do
      with_modified_env(MOVIDESK_ACCOUNT_ID: nil) do
        get session_path
      end

      expect(response).to have_http_status(:found)
      expect(response.location).to eq(base_url)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end
  end

  context 'with a user that is not eligible for the login', :skip_sign_in do
    before do
      # The SPA authenticates with the cookie, not the Rails session.
      cookies['cw_d_session_info'] = user.create_new_auth_token.to_json
    end

    it 'falls back when the user is unconfirmed' do
      user.update!(confirmed_at: nil)

      get session_path

      expect(response).to have_http_status(:found)
      expect(response.location).to eq(base_url)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end

    it 'falls back when the user has a pending e-mail change' do
      user.update!(unconfirmed_email: 'pending@example.com')

      get session_path

      expect(response).to have_http_status(:found)
      expect(response.location).to eq(base_url)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end

    it 'falls back when the user is not active for authentication' do
      allow(User).to receive(:find_by).and_call_original
      allow(User).to receive(:find_by).with(uid: user.uid).and_return(user)
      allow(user).to receive(:active_for_authentication?).and_return(false)

      get session_path

      expect(response).to have_http_status(:found)
      expect(response.location).to eq(base_url)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end
  end

  context 'with cross-site requests' do
    it 'rejects a cross-site request' do
      get session_path, headers: { 'Sec-Fetch-Site' => 'cross-site' }

      expect(response).to have_http_status(:forbidden)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end

    it 'rejects a same-site request' do
      get session_path, headers: { 'Sec-Fetch-Site' => 'same-site' }

      expect(response).to have_http_status(:forbidden)
      expect(a_request(:get, generate_token_url)).not_to have_been_made
    end

    it 'accepts a same-origin request' do
      stub_generate_token

      get session_path, headers: { 'Sec-Fetch-Site' => 'same-origin' }

      expect(response).to have_http_status(:found)
      expect(response.location).to start_with("#{base_url}/ExternalLoginToken/AccessUrl")
    end
  end

  it 'filters the temporary token from redirect logs' do
    expect(Rails.application.config.filter_redirect).to include(/ExternalLoginToken/)
  end

  context 'without a signed-in user' do
    before { sign_out user }

    it 'returns unauthorized' do
      get session_path

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
