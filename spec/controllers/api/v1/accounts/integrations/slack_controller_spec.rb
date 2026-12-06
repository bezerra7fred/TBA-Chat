require 'rails_helper'

RSpec.describe 'Integration Slack API', type: :request do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }

  describe 'POST /api/v1/accounts/{account.id}/integrations/slack' do
    it 'answers 422 instead of 500 when Slack rejects the authorization code' do
      builder = instance_double(Integrations::Slack::HookBuilder)
      allow(Integrations::Slack::HookBuilder).to receive(:new).and_return(builder)
      allow(builder).to receive(:perform).and_raise(Slack::Web::Api::Errors::SlackError.new('invalid_code'))

      expect do
        post "/api/v1/accounts/#{account.id}/integrations/slack",
             params: { code: 'bad-code' }, headers: admin.create_new_auth_token, as: :json
      end.not_to change(Integrations::Hook, :count)

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body['error']).to eq(I18n.t('errors.slack.authorization_failed'))
    end
  end
end
