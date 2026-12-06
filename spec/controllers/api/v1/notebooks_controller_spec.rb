require 'rails_helper'

RSpec.describe 'Notebook API', type: :request do
  let!(:account) { create(:account) }
  let!(:user) { create(:user, account: account, role: :agent) }
  let!(:other_user) { create(:user, account: account, role: :agent) }
  let(:headers) { user.create_new_auth_token }
  let(:other_headers) { other_user.create_new_auth_token }

  def parsed_body
    JSON.parse(response.body, symbolize_names: true)
  end

  describe 'GET /api/v1/notebook' do
    it 'requires authentication' do
      get '/api/v1/notebook', as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns an empty notebook and keeps a single row across reads' do
      get '/api/v1/notebook', headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body[:tabs]).to eq([])
      expect(parsed_body[:active_tab_id]).to be_nil
      expect(parsed_body[:max_tabs]).to eq(Notebook::MAX_TABS)

      expect { get '/api/v1/notebook', headers: headers, as: :json }.not_to change(Notebook, :count)
    end

    it 'never exposes the tabs of another user' do
      foreign_notebook = Notebook.for(other_user)
      create(:notebook_tab, notebook: foreign_notebook, title: 'Segredo', content: 'Conteúdo reservado')

      get '/api/v1/notebook', headers: headers, as: :json

      expect(parsed_body[:tabs]).to eq([])
      expect(response.body).not_to include('Segredo')
    end
  end

  describe 'POST /api/v1/notebook_tabs' do
    it 'requires authentication' do
      post '/api/v1/notebook_tabs', params: { notebook_tab: { title: 'Ideias' } }, as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'creates a tab with the default title and the next position' do
      post '/api/v1/notebook_tabs', params: { notebook_tab: {} }, headers: headers, as: :json

      expect(response).to have_http_status(:created)
      expect(parsed_body[:title]).to eq(I18n.t('notebooks.default_title'))
      expect(parsed_body[:position]).to eq(0)

      post '/api/v1/notebook_tabs', params: { notebook_tab: { title: 'Segunda' } }, headers: headers, as: :json

      expect(parsed_body[:position]).to eq(1)
      expect(Notebook.for(user).tabs.count).to eq(2)
    end

    it 'keeps the content of each tab independent' do
      post '/api/v1/notebook_tabs',
           params: { notebook_tab: { title: 'A', content: 'Texto A' } }, headers: headers, as: :json
      first_id = parsed_body[:id]
      post '/api/v1/notebook_tabs',
           params: { notebook_tab: { title: 'B', content: 'Texto B' } }, headers: headers, as: :json

      expect(Notebook.for(user).tabs.find(first_id).content).to eq('Texto A')
      expect(Notebook.for(user).tabs.count).to eq(2)
    end

    it 'refuses a tab beyond the notebook limit' do
      Notebook::MAX_TABS.times { |index| create(:notebook_tab, notebook: Notebook.for(user), position: index) }

      post '/api/v1/notebook_tabs', params: { notebook_tab: { title: 'Excedente' } }, headers: headers, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(Notebook.for(user).tabs.count).to eq(Notebook::MAX_TABS)
    end

    it 'reuses a freed position after deleting a middle tab and still caps the notebook' do
      notebook = Notebook.for(user)
      Notebook::MAX_TABS.times { |index| create(:notebook_tab, notebook: notebook, position: index) }
      middle_tab = notebook.tabs.find_by!(position: 5)

      delete "/api/v1/notebook_tabs/#{middle_tab.id}", headers: headers, as: :json
      expect(response).to have_http_status(:success)

      post '/api/v1/notebook_tabs', params: { notebook_tab: { title: 'Reuso' } }, headers: headers, as: :json
      expect(response).to have_http_status(:created)
      expect(parsed_body[:position]).to eq(5)

      post '/api/v1/notebook_tabs', params: { notebook_tab: { title: 'Sem vaga' } }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
    end
  end

  describe 'PATCH /api/v1/notebook_tabs/:id' do
    let!(:tab) { create(:notebook_tab, notebook: Notebook.for(user), title: 'Antiga', content: 'Antes') }

    it 'requires authentication' do
      patch "/api/v1/notebook_tabs/#{tab.id}", params: { notebook_tab: { content: 'Depois' } }, as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'renames the tab and autosaves its content' do
      patch "/api/v1/notebook_tabs/#{tab.id}",
            params: { notebook_tab: { title: 'Planejamento', content: 'Texto novo' } },
            headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body[:title]).to eq('Planejamento')
      expect(parsed_body[:content]).to eq('Texto novo')
      expect(tab.reload.content).to eq('Texto novo')
    end

    it 'rejects content beyond the size limit' do
      patch "/api/v1/notebook_tabs/#{tab.id}",
            params: { notebook_tab: { content: 'a' * (NotebookTab::MAX_CONTENT_LENGTH + 1) } },
            headers: headers, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(tab.reload.content).to eq('Antes')
    end

    it 'rejects a title beyond the size limit' do
      patch "/api/v1/notebook_tabs/#{tab.id}",
            params: { notebook_tab: { title: 'a' * (NotebookTab::MAX_TITLE_LENGTH + 1) } },
            headers: headers, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(tab.reload.title).to eq('Antiga')
    end

    it 'ignores position on update because the server owns the ordering' do
      original_position = tab.position

      patch "/api/v1/notebook_tabs/#{tab.id}",
            params: { notebook_tab: { position: 99, title: 'Nova' } },
            headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(tab.reload.position).to eq(original_position)
      expect(tab.reload.title).to eq('Nova')
    end

    it 'returns 404 for a tab of another user without changing it' do
      foreign_tab = create(:notebook_tab, notebook: Notebook.for(other_user), content: 'Reservado')

      patch "/api/v1/notebook_tabs/#{foreign_tab.id}",
            params: { notebook_tab: { content: 'Invasão' } },
            headers: headers, as: :json

      expect(response).to have_http_status(:not_found)
      expect(foreign_tab.reload.content).to eq('Reservado')
    end
  end

  describe 'DELETE /api/v1/notebook_tabs/:id' do
    it 'requires authentication' do
      tab = create(:notebook_tab, notebook: Notebook.for(user))

      delete "/api/v1/notebook_tabs/#{tab.id}", as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'removes the tab and picks the first remaining one when the active tab goes' do
      notebook = Notebook.for(user)
      first_tab = create(:notebook_tab, notebook: notebook, position: 0)
      active_tab = create(:notebook_tab, notebook: notebook, position: 1)
      notebook.update!(active_tab: active_tab)

      delete "/api/v1/notebook_tabs/#{active_tab.id}", headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body[:active_tab_id]).to eq(first_tab.id)
      expect(parsed_body[:tabs].map { |tab| tab[:id] }).to eq([first_tab.id])
    end

    it 'returns 404 for a tab of another user without deleting it' do
      foreign_tab = create(:notebook_tab, notebook: Notebook.for(other_user))

      expect do
        delete "/api/v1/notebook_tabs/#{foreign_tab.id}", headers: headers, as: :json
      end.not_to change(NotebookTab, :count)

      expect(response).to have_http_status(:not_found)
    end
  end

  describe 'PATCH /api/v1/notebook' do
    let!(:tab) { create(:notebook_tab, notebook: Notebook.for(user)) }

    it 'requires authentication' do
      patch '/api/v1/notebook', params: { notebook: { active_tab_id: tab.id } }, as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'records the active tab' do
      patch '/api/v1/notebook', params: { notebook: { active_tab_id: tab.id } }, headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body[:active_tab_id]).to eq(tab.id)
      expect(Notebook.for(user).active_tab_id).to eq(tab.id)
    end

    it 'rejects an active tab that belongs to another user' do
      foreign_tab = create(:notebook_tab, notebook: Notebook.for(other_user))

      patch '/api/v1/notebook',
            params: { notebook: { active_tab_id: foreign_tab.id } }, headers: headers, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(Notebook.for(user).active_tab_id).to be_nil
    end
  end

  describe 'api_access_token access' do
    it 'reads the notebook of the token owner' do
      create(:notebook_tab, notebook: Notebook.for(user), title: 'Via token', content: 'Conteúdo via token')

      get '/api/v1/notebook', headers: { api_access_token: user.access_token.token }, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body[:tabs].first[:title]).to eq('Via token')
    end

    context 'when the account enforces MFA' do
      before do
        skip('Skipping since MFA is not configured in this environment') unless Chatwoot.encryption_configured?
        account.update!(enforce_mfa: true)
      end

      it 'blocks a non-enrolled user over api_access_token' do
        get '/api/v1/notebook', headers: { api_access_token: user.access_token.token }, as: :json

        expect(response).to have_http_status(:forbidden)
        expect(parsed_body[:error_code]).to eq('mfa_enrollment_required')
      end

      it 'allows an enrolled user over api_access_token' do
        user.enable_two_factor!
        user.update!(otp_required_for_login: true)

        get '/api/v1/notebook', headers: { api_access_token: user.access_token.token }, as: :json

        expect(response).to have_http_status(:success)
      end
    end
  end

  describe 'parameter logging' do
    it 'filters the tab title and body out of the request log' do
      filter = ActiveSupport::ParameterFilter.new(
        Rails.application.config.filter_parameters
      )

      filtered = filter.filter(
        'notebook_tab' => { 'title' => 'Título secreto', 'content' => 'Corpo secreto' }
      )

      expect(filtered.to_s).not_to include('Título secreto')
      expect(filtered.to_s).not_to include('Corpo secreto')
    end
  end
end
