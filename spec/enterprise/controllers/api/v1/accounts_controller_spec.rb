require 'rails_helper'
require 'base64'

RSpec.describe 'Enterprise Accounts API', type: :request do
  describe 'POST /api/v1/accounts' do
    let(:email) { Faker::Internet.email }
    let(:user_full_name) { Faker::Name.name_with_middle }
    let(:first_touch_cookie) { Base64.urlsafe_encode64({ source: 'reddit', source_type: 'paid_social' }.to_json, padding: false) }
    let(:last_touch_cookie) { Base64.urlsafe_encode64({ source: 'github', source_type: 'referral' }.to_json, padding: false) }
    let(:attribution_cookie_header) do
      {
        'Cookie' => [
          "#{Internal::Accounts::MarketingAttributionService::FIRST_TOUCH_COOKIE}=#{first_touch_cookie}",
          "#{Internal::Accounts::MarketingAttributionService::LAST_TOUCH_COOKIE}=#{last_touch_cookie}"
        ].join('; ')
      }
    end

    before do
      allow(ChatwootApp).to receive(:chatwoot_cloud?).and_return(true)
    end

    after { configure_dashboard_workspace_creation(false) }

    def configure_dashboard_workspace_creation(enabled)
      InstallationConfig.where(name: 'CREATE_NEW_ACCOUNT_FROM_DASHBOARD')
                        .first_or_initialize
                        .update!(value: enabled, locked: false)
      GlobalConfig.clear_cache
    end

    it 'blocks public signup before recording marketing attribution when the generic flag is enabled' do
      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'true' do
          post api_v1_accounts_url,
               params: {
                 account_name: 'test',
                 email: email,
                 user: nil,
                 locale: nil,
                 user_full_name: user_full_name,
                 password: 'Password1!'
               },
               headers: attribution_cookie_header,
               as: :json
        end
      end.not_to have_enqueued_job(Internal::Accounts::MarketingConversionTrackingJob)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not record marketing attribution for authenticated add-workspace requests' do
      existing_user = create(:user, :administrator, account: create(:account), password: 'Password1!')
      configure_dashboard_workspace_creation(true)

      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'true' do
          post api_v1_accounts_url,
               params: { account_name: 'Second Account', email: existing_user.email,
                         user_full_name: existing_user.name, password: 'Password1!' },
               headers: existing_user.create_new_auth_token.merge(attribution_cookie_header),
               as: :json
        end
      end.not_to have_enqueued_job(Internal::Accounts::MarketingConversionTrackingJob)

      expect(response).to have_http_status(:success)
      account = Account.find(response.parsed_body.dig('data', 'account_id'))
      expect(account.internal_attributes).not_to include('marketing_attribution')
    end
  end

  describe 'GET /api/v1/accounts/{account.id}' do
    let(:account) { create(:account) }
    let(:admin) { create(:user, account: account, role: :administrator) }

    before do
      Redis::Alfred.set(Redis::Alfred::LATEST_CHATWOOT_VERSION, '4.16.1')
    end

    it 'hides the latest chatwoot version on cloud' do
      allow(ChatwootApp).to receive(:chatwoot_cloud?).and_return(true)

      get "/api/v1/accounts/#{account.id}",
          headers: admin.create_new_auth_token,
          as: :json

      expect(response.parsed_body['latest_chatwoot_version']).to be_nil
    end

    it 'exposes the latest chatwoot version on self-hosted enterprise' do
      allow(ChatwootApp).to receive(:chatwoot_cloud?).and_return(false)

      get "/api/v1/accounts/#{account.id}",
          headers: admin.create_new_auth_token,
          as: :json

      expect(response.parsed_body['latest_chatwoot_version']).to eq('4.16.1')
    end
  end
end
