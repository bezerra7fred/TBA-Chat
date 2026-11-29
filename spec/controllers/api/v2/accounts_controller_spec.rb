require 'rails_helper'

RSpec.describe 'Accounts API', type: :request do
  describe 'POST /api/v2/accounts' do
    let(:email) { Faker::Internet.email }
    let(:params) { { email: email, user: nil, locale: nil, password: 'Password1!' } }

    it 'blocks public account creation and responds with 404' do
      post api_v2_accounts_url,
           params: params,
           as: :json

      expect(response).to have_http_status(:not_found)
    end

    %w[true].each do |signup_setting|
      it "does not let ENABLE_ACCOUNT_SIGNUP=#{signup_setting} enable public account creation" do
        expect do
          with_modified_env ENABLE_ACCOUNT_SIGNUP: signup_setting,
                            CW_API_ONLY_SERVER: 'false' do
            post api_v2_accounts_url, params: params, as: :json
          end
        end.not_to change(Account, :count)

        expect(response).to have_http_status(:not_found)
      end
    end

    it 'does not allow public account creation in explicit API-only mode' do
      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'api_only', CW_API_ONLY_SERVER: 'false' do
          post api_v2_accounts_url, params: params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not allow public account creation when the API-only deployment flag is enabled' do
      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false', CW_API_ONLY_SERVER: 'true' do
          post api_v2_accounts_url, params: params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not allow the persisted API-only signup sentinel' do
      InstallationConfig.where(name: 'ENABLE_ACCOUNT_SIGNUP').first_or_initialize.update!(value: 'api_only', locked: false)

      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false',
                          CW_API_ONLY_SERVER: 'false' do
          post api_v2_accounts_url, params: params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not let persisted signup configuration enable public account creation' do
      InstallationConfig.where(name: 'ACCOUNT_SIGNUP_ENABLED').first_or_initialize.update!(value: true, locked: false)

      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false', CW_API_ONLY_SERVER: 'false' do
          expect(GlobalConfigService.account_signup_enabled?).to be true
          post api_v2_accounts_url, params: params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end
  end
end
