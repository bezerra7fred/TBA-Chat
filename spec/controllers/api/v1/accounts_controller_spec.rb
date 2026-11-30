require 'rails_helper'

RSpec.describe 'Accounts API', type: :request do
  def configure_dashboard_workspace_creation(enabled)
    InstallationConfig.where(name: 'CREATE_NEW_ACCOUNT_FROM_DASHBOARD')
                      .first_or_initialize
                      .update!(value: enabled, locked: false)
    GlobalConfig.clear_cache
  end

  describe 'POST /api/v1/accounts' do
    let(:email) { Faker::Internet.email }
    let(:user_full_name) { Faker::Name.name_with_middle }
    let(:signup_params) do
      { account_name: 'test', email: email, user_full_name: user_full_name, password: 'Password1!' }
    end

    it 'blocks public account creation and responds with 404' do
      post api_v1_accounts_url,
           params: signup_params,
           as: :json

      expect(response).to have_http_status(:not_found)
    end

    %w[true].each do |signup_setting|
      it "does not let ENABLE_ACCOUNT_SIGNUP=#{signup_setting} enable public account creation" do
        expect do
          with_modified_env ENABLE_ACCOUNT_SIGNUP: signup_setting,
                            CW_API_ONLY_SERVER: 'false' do
            post api_v1_accounts_url, params: signup_params, as: :json
          end
        end.not_to change(Account, :count)

        expect(response).to have_http_status(:not_found)
      end
    end

    it 'does not allow public account creation in explicit API-only mode' do
      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'api_only', CW_API_ONLY_SERVER: 'false' do
          post api_v1_accounts_url, params: signup_params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not allow public account creation when the API-only deployment flag is enabled' do
      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false', CW_API_ONLY_SERVER: 'true' do
          post api_v1_accounts_url, params: signup_params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not allow the persisted API-only signup sentinel' do
      InstallationConfig.where(name: 'ENABLE_ACCOUNT_SIGNUP').first_or_initialize.update!(value: 'api_only', locked: false)

      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false',
                          CW_API_ONLY_SERVER: 'false' do
          post api_v1_accounts_url, params: signup_params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'does not let persisted signup configuration enable public account creation' do
      InstallationConfig.where(name: 'ACCOUNT_SIGNUP_ENABLED').first_or_initialize.update!(value: true, locked: false)

      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false', CW_API_ONLY_SERVER: 'false' do
          expect(GlobalConfigService.account_signup_enabled?).to be true
          post api_v1_accounts_url, params: signup_params, as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end

    it 'allows the dedicated Shopify pending-install signup when general signup is disabled' do
      token = SecureRandom.hex(16)
      account = create(:account)
      user = create(:user, email: email, account: account)
      signup_service = instance_double(Shopify::SignupService, perform: [user, account])
      captcha = instance_double(ChatwootCaptcha, valid?: true)
      InstallationConfig.where(name: 'ACCOUNT_SIGNUP_ENABLED').first_or_initialize.update!(value: false, locked: false)

      allow(Shopify::FeatureGate).to receive(:enabled?).and_return(true)
      allow(Shopify::PendingInstallation).to receive(:pending?).with(token: token).and_return(true)
      allow(Shopify::SignupService).to receive(:new).and_return(signup_service)
      allow(ChatwootCaptcha).to receive(:new).and_return(captcha)

      with_modified_env ENABLE_ACCOUNT_SIGNUP: 'false',
                        CW_API_ONLY_SERVER: 'false' do
        expect(GlobalConfigService.account_signup_enabled?).to be false
        post api_v1_accounts_url,
             params: signup_params.merge(shopify_pending_install_token: token),
             as: :json
      end

      expect(response).to have_http_status(:success)
      expect(Shopify::SignupService).to have_received(:new).with(hash_including(shopify_pending_install_token: token))
      expect(signup_service).to have_received(:perform)
    end

    it 'blocks account creation even with Shopify pending installation token' do
      post api_v1_accounts_url,
           params: {
             account_name: 'Shopify Store',
             email: email,
             user_full_name: user_full_name,
             password: 'Password1!',
             shopify_pending_install_token: SecureRandom.hex(16)
           },
           as: :json

      expect(response).to have_http_status(:not_found)
    end

    context 'when an authenticated user tries to add a workspace' do
      let!(:tenant) { create(:account) }
      let!(:admin_user) { create(:user, account: tenant, role: :administrator) }
      let!(:agent_user) { create(:user, account: tenant, role: :agent) }
      let(:workspace_params) do
        { account_name: 'Second Account', email: admin_user.email, user_full_name: admin_user.name, password: 'Password1!' }
      end

      after { configure_dashboard_workspace_creation(false) }

      it 'blocks the flow while CREATE_NEW_ACCOUNT_FROM_DASHBOARD is disabled' do
        configure_dashboard_workspace_creation(false)
        headers = admin_user.create_new_auth_token
        params = workspace_params

        expect do
          with_modified_env ENABLE_ACCOUNT_SIGNUP: 'true' do
            post api_v1_accounts_url, params: params, headers: headers, as: :json
          end
        end.not_to change(Account, :count)

        expect(response).to have_http_status(:not_found)
        expect(Account.where(name: 'Second Account')).not_to exist
      end

      it 'blocks a regular authenticated agent even when the flag is enabled' do
        configure_dashboard_workspace_creation(true)
        headers = agent_user.create_new_auth_token
        params = workspace_params.merge(email: agent_user.email, user_full_name: agent_user.name)
        previous_accounts = agent_user.accounts.pluck(:id)

        expect do
          post api_v1_accounts_url, params: params, headers: headers, as: :json
        end.not_to change(Account, :count)

        expect(response).to have_http_status(:not_found)
        expect(agent_user.reload.accounts.pluck(:id)).to eq(previous_accounts)
      end

      it 'blocks an agent from another tenant from creating a workspace' do
        other_tenant = create(:account)
        outsider = create(:user, account: other_tenant, role: :agent)
        configure_dashboard_workspace_creation(true)
        headers = outsider.create_new_auth_token
        params = workspace_params.merge(email: outsider.email, user_full_name: outsider.name)

        expect do
          post api_v1_accounts_url, params: params, headers: headers, as: :json
        end.not_to change(Account, :count)

        expect(response).to have_http_status(:not_found)
        expect(Account.where(name: 'Second Account')).not_to exist
      end

      it 'allows an administrator to create a workspace when explicitly enabled' do
        configure_dashboard_workspace_creation(true)
        headers = admin_user.create_new_auth_token
        params = workspace_params

        expect do
          post api_v1_accounts_url, params: params, headers: headers, as: :json
        end.to change(Account, :count).by(1)

        new_account_id = response.parsed_body.dig('data', 'account_id')
        expect(response).to have_http_status(:success)
        expect(new_account_id).to be_present
        expect(AccountUser.find_by(user: admin_user, account_id: new_account_id)&.administrator?).to be true
        expect(admin_user.reload.accounts.map(&:id)).to include(new_account_id)
      end
    end
  end

  describe 'GET /api/v1/accounts/{account.id}' do
    let(:account) { create(:account) }
    let(:agent) { create(:user, account: account, role: :agent) }
    let(:user_without_access) { create(:user) }
    let(:admin) { create(:user, account: account, role: :administrator) }

    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        get "/api/v1/accounts/#{account.id}"
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an unauthorized user' do
      it 'returns unauthorized' do
        get "/api/v1/accounts/#{account.id}",
            headers: user_without_access.create_new_auth_token

        expect(response).to have_http_status(:not_found)
      end
    end

    context 'when it is an authenticated user' do
      it 'shows an account' do
        account.update(name: 'new name')

        get "/api/v1/accounts/#{account.id}",
            headers: admin.create_new_auth_token,
            as: :json

        expect(response).to have_http_status(:success)
        expect(response).to conform_schema(200)
        expect(response.body).to include(account.name)
        expect(response.body).to include(account.locale)
        expect(response.body).to include(account.domain)
        expect(response.body).to include(account.support_email)
        expect(response.body).to include(account.locale)
      end

      it 'exposes the latest chatwoot version' do
        Redis::Alfred.set(Redis::Alfred::LATEST_CHATWOOT_VERSION, '4.16.1')

        get "/api/v1/accounts/#{account.id}",
            headers: admin.create_new_auth_token,
            as: :json

        expect(response.parsed_body['latest_chatwoot_version']).to eq('4.16.1')
      end

      it 'exposes the Shopify account feature when the installation switch is enabled' do
        account.enable_features!('shopify_integration')
        allow(GlobalConfigService).to receive(:load).and_call_original
        InstallationConfig.where(name: 'ENABLE_SHOPIFY_INTEGRATION').first_or_initialize.update!(value: true)

        get "/api/v1/accounts/#{account.id}",
            headers: admin.create_new_auth_token,
            as: :json

        expect(response.parsed_body.dig('features', 'shopify_integration')).to be true
      end

      it 'hides the Shopify account feature when the installation switch is disabled' do
        account.enable_features!('shopify_integration')
        allow(GlobalConfigService).to receive(:load).and_call_original
        InstallationConfig.where(name: 'ENABLE_SHOPIFY_INTEGRATION').first_or_initialize.update!(value: false)

        get "/api/v1/accounts/#{account.id}",
            headers: admin.create_new_auth_token,
            as: :json

        expect(response.parsed_body.fetch('features')).not_to have_key('shopify_integration')
      end

      it 'exposes the reporting timezone as an IANA identifier for browser reports' do
        account.update!(reporting_timezone: 'Pacific Time (US & Canada)')

        get "/api/v1/accounts/#{account.id}", headers: admin.create_new_auth_token, as: :json

        expect(response.parsed_body['reporting_timezone']).to eq('America/Los_Angeles')
      end
    end

    context 'when API and webhook access is disabled for the account' do
      it 'returns forbidden for API token authentication' do
        account_scope = double
        allow(account_scope).to receive(:find).with(account.id.to_s).and_return(account)
        allow_any_instance_of(User).to receive(:accounts).and_return(account_scope) # rubocop:disable RSpec/AnyInstance
        allow(account).to receive(:api_and_webhooks_enabled?).and_return(false)

        get "/api/v1/accounts/#{account.id}",
            headers: { api_access_token: admin.access_token.token },
            as: :json

        expect(response).to have_http_status(:forbidden)
        expect(response.parsed_body['error']).to eq('API access is not enabled for this account')
      end
    end
  end

  describe 'GET /api/v1/accounts/{account.id}/cache_keys' do
    let(:account) { create(:account) }
    let(:admin) { create(:user, account: account, role: :administrator) }

    it 'returns cache_keys as expected' do
      account.update(auto_resolve_duration: 30)

      get "/api/v1/accounts/#{account.id}/cache_keys",
          headers: admin.create_new_auth_token,
          as: :json

      expect(response).to have_http_status(:success)
      expect(response.parsed_body['cache_keys'].keys).to match_array(%w[label inbox team canned_response])
    end

    it 'sets the appropriate cache headers' do
      get "/api/v1/accounts/#{account.id}/cache_keys",
          headers: admin.create_new_auth_token,
          as: :json

      expect(response.headers['Cache-Control']).to include('max-age=10')
      expect(response.headers['Cache-Control']).to include('private')
      expect(response.headers['Cache-Control']).to include('stale-while-revalidate=300')
    end

    context 'when API and webhook access is disabled for the account' do
      it 'returns forbidden for API token authentication' do
        account_scope = double
        allow(account_scope).to receive(:find).with(account.id.to_s).and_return(account)
        allow_any_instance_of(User).to receive(:accounts).and_return(account_scope) # rubocop:disable RSpec/AnyInstance
        allow(account).to receive(:api_and_webhooks_enabled?).and_return(false)

        get "/api/v1/accounts/#{account.id}/cache_keys",
            headers: { api_access_token: admin.access_token.token },
            as: :json

        expect(response).to have_http_status(:forbidden)
      end
    end
  end

  describe 'PATCH /api/v1/accounts/{account.id}' do
    let(:account) { create(:account) }
    let(:agent) { create(:user, account: account, role: :agent) }
    let(:admin) { create(:user, account: account, role: :administrator) }

    context 'with mfa enforcement setting' do
      before do
        skip('Skipping since MFA is not configured in this environment') unless Chatwoot.encryption_configured?
      end

      after { configure_dashboard_workspace_creation(false) }

      it 'allows administrators to enable enforce_mfa via session auth' do
        patch "/api/v1/accounts/#{account.id}",
              params: { enforce_mfa: true },
              headers: admin.create_new_auth_token,
              as: :json

        expect(response).to have_http_status(:success)
        expect(account.reload.enforce_mfa?).to be true
      end

      it 'ignores enforce_mfa when mfa feature unavailable' do
        allow(Chatwoot).to receive(:mfa_enabled?).and_return(false)

        patch "/api/v1/accounts/#{account.id}",
              params: { enforce_mfa: true },
              headers: admin.create_new_auth_token,
              as: :json

        expect(response).to have_http_status(:success)
        expect(account.reload.settings['enforce_mfa']).to be_nil
      end

      it 'blocks an unenrolled admin token from updating the account' do
        account.update!(enforce_mfa: true)

        patch "/api/v1/accounts/#{account.id}",
              params: { enforce_mfa: false },
              headers: { api_access_token: admin.access_token.token },
              as: :json

        expect(response).to have_http_status(:forbidden)
        expect(response.parsed_body['error_code']).to eq('mfa_enrollment_required')
        expect(account.reload.enforce_mfa?).to be true
      end

      it 'blocks an enforcement-pending administrator from creating a workspace even when enabled' do
        account.update!(enforce_mfa: true)
        configure_dashboard_workspace_creation(true)

        expect do
          post '/api/v1/accounts',
               params: { account_name: 'new team', email: admin.email, user_full_name: admin.name },
               headers: { api_access_token: admin.access_token.token },
               as: :json
        end.not_to change(Account, :count)

        expect(response).to have_http_status(:forbidden)
        expect(response.parsed_body['error_code']).to eq('mfa_enrollment_required')
      end

      it 'does not allow SAML users to bypass disabled public signup' do
        account.update!(enforce_mfa: true)
        admin.update!(provider: 'saml')

        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'true' do
          post '/api/v1/accounts',
               params: { account_name: 'new team', email: admin.email, user_full_name: admin.name },
               headers: { api_access_token: admin.access_token.token },
               as: :json
        end

        expect(response).to have_http_status(:not_found)
      end
    end

    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        patch "/api/v1/accounts/#{account.id}"
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an unauthorized user' do
      it 'returns unauthorized' do
        patch "/api/v1/accounts/#{account.id}",
              headers: agent.create_new_auth_token

        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      params = {
        name: 'New Name',
        locale: 'en',
        domain: 'example.com',
        support_email: 'care@example.com',
        auto_resolve_after: 40,
        auto_resolve_message: 'Auto resolved',
        auto_resolve_ignore_waiting: false,
        timezone: 'Asia/Kolkata',
        industry: 'Technology',
        company_size: '1-10'
      }

      it 'returns a valid schema' do
        patch "/api/v1/accounts/#{account.id}",
              params: params,
              headers: admin.create_new_auth_token,
              as: :json

        expect(response).to conform_schema(200)
      end

      it 'modifies an account' do
        patch "/api/v1/accounts/#{account.id}",
              params: params,
              headers: admin.create_new_auth_token,
              as: :json

        expect(response).to have_http_status(:success)
        expect(account.reload.name).to eq(params[:name])
        expect(account.reload.locale).to eq(params[:locale])
        expect(account.reload.domain).to eq(params[:domain])
        expect(account.reload.support_email).to eq(params[:support_email])

        %w[auto_resolve_after auto_resolve_message auto_resolve_ignore_waiting].each do |attribute|
          expect(account.reload.settings[attribute]).to eq(params[attribute.to_sym])
        end

        %w[timezone industry company_size].each do |attribute|
          expect(account.reload.custom_attributes[attribute]).to eq(params[attribute.to_sym])
        end
      end

      it 'updates onboarding step to invite_team if onboarding step is present in account custom attributes' do
        account.update(custom_attributes: { onboarding_step: 'account_update' })
        patch "/api/v1/accounts/#{account.id}",
              params: params,
              headers: admin.create_new_auth_token,
              as: :json

        expect(account.reload.custom_attributes['onboarding_step']).to eq('invite_team')
      end

      it 'will not update onboarding step if onboarding step is not present in account custom attributes' do
        patch "/api/v1/accounts/#{account.id}",
              params: params,
              headers: admin.create_new_auth_token,
              as: :json

        expect(account.reload.custom_attributes['onboarding_step']).to be_nil
      end

      it 'Throws error 422' do
        params[:name] = 'test' * 999

        patch "/api/v1/accounts/#{account.id}",
              params: params,
              headers: admin.create_new_auth_token,
              as: :json

        expect(response).to have_http_status(:unprocessable_entity)
        json_response = response.parsed_body
        expect(json_response['message']).to eq('Name is too long (maximum is 255 characters)')
      end
    end

    context 'when API and webhook access is disabled for the account' do
      it 'returns forbidden without modifying the account for API token authentication' do
        account_scope = double
        allow(account_scope).to receive(:find).with(account.id.to_s).and_return(account)
        allow_any_instance_of(User).to receive(:accounts).and_return(account_scope) # rubocop:disable RSpec/AnyInstance
        allow(account).to receive(:api_and_webhooks_enabled?).and_return(false)

        expect do
          patch "/api/v1/accounts/#{account.id}",
                params: { name: 'Updated through API' },
                headers: { api_access_token: admin.access_token.token },
                as: :json
        end.not_to(change { account.reload.name })

        expect(response).to have_http_status(:forbidden)
      end
    end
  end

  describe 'POST /api/v1/accounts/{account.id}/update_active_at' do
    let(:account) { create(:account) }
    let(:agent) { create(:user, account: account, role: :agent) }

    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        post "/api/v1/accounts/#{account.id}/update_active_at"
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      it 'modifies an account' do
        expect(agent.account_users.first.active_at).to be_nil
        post "/api/v1/accounts/#{account.id}/update_active_at",
             params: {},
             headers: agent.create_new_auth_token,
             as: :json

        expect(response).to have_http_status(:success)
        expect(agent.account_users.first.active_at).not_to be_nil
      end
    end

    context 'when API and webhook access is disabled for the account' do
      it 'returns forbidden without updating active_at for API token authentication' do
        account_scope = double
        allow(account_scope).to receive(:find).with(account.id.to_s).and_return(account)
        allow_any_instance_of(User).to receive(:accounts).and_return(account_scope) # rubocop:disable RSpec/AnyInstance
        allow(account).to receive(:api_and_webhooks_enabled?).and_return(false)
        account_user = agent.account_users.first

        post "/api/v1/accounts/#{account.id}/update_active_at",
             headers: { api_access_token: agent.access_token.token },
             as: :json

        expect(response).to have_http_status(:forbidden)
        expect(account_user.reload.active_at).to be_nil
      end
    end
  end
end
