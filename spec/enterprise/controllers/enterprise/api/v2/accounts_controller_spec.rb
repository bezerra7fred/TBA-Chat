require 'rails_helper'

RSpec.describe Enterprise::Api::V2::AccountsController, type: :request do
  describe 'POST /api/v2/accounts' do
    it 'blocks public signup before Enterprise enrichment when the generic flag is enabled' do
      expect(AccountBuilder).not_to receive(:new)
      expect(Enterprise::ClearbitLookupService).not_to receive(:lookup)

      expect do
        with_modified_env ENABLE_ACCOUNT_SIGNUP: 'true' do
          post api_v2_accounts_url,
               params: { email: Faker::Internet.email, password: 'Password1!' },
               as: :json
        end
      end.not_to change(Account, :count)

      expect(response).to have_http_status(:not_found)
    end
  end
end
