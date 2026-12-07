require 'rails_helper'

# The old per-account notepad was copied to the notebook tabs by
# 20261206150000 and its table is kept for rollback. Its API was removed so the
# copied text cannot be read around the notebook screen lock.
RSpec.describe 'Legacy agent notepad API', type: :request do
  let!(:account) { create(:account) }
  let!(:user) { create(:user, account: account, role: :agent) }
  let(:legacy_path) { "/api/v1/accounts/#{account.id}/agent_notepad" }
  let(:secret) { 'Rascunho antigo reservado' }

  before do
    create(:agent_notepad, account: account, user: user, content: secret)
    create(:notebook_tab, notebook: Notebook.for(user), content: secret)
  end

  it 'has no route left to the legacy controller' do
    %i[get put patch].each do |verb|
      expect { Rails.application.routes.recognize_path(legacy_path, method: verb) }
        .to raise_error(ActionController::RoutingError)
    end
    expect(Rails.application.routes.routes.map { |route| route.defaults[:controller].to_s }).not_to include(a_string_matching(/agent_notepad/))
  end

  context 'when the notebook has a password' do
    before { Notebook.for(user).change_password!('segredo1') }

    it 'does not return the legacy text to the dashboard session' do
      get legacy_path, headers: user.create_new_auth_token, as: :json

      expect(response).to have_http_status(:not_found)
      expect(response.body).not_to include(secret)
    end

    it 'does not return the legacy text to an API access token' do
      get legacy_path, headers: { api_access_token: user.access_token.token }, as: :json

      expect(response).to have_http_status(:not_found)
      expect(response.body).not_to include(secret)
    end

    it 'does not accept writes and keeps the legacy row for rollback' do
      put legacy_path, params: { agent_notepad: { content: 'Outro texto' } },
                       headers: user.create_new_auth_token, as: :json

      expect(response).to have_http_status(:not_found)
      expect(AgentNotepad.find_by!(account: account, user: user).content).to eq(secret)
    end

    it 'keeps the migrated text behind the notebook lock' do
      get '/api/v1/notebook', headers: user.create_new_auth_token, as: :json

      expect(response).to have_http_status(:ok)
      expect(response.body).not_to include(secret)
    end
  end

  context 'without a notebook password' do
    it 'serves the migrated text only through the notebook' do
      get legacy_path, headers: user.create_new_auth_token, as: :json
      expect(response).to have_http_status(:not_found)

      get '/api/v1/notebook', headers: user.create_new_auth_token, as: :json
      expect(response).to have_http_status(:ok)
      expect(response.body).to include(secret)
    end
  end
end
