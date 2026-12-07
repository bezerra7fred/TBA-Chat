require 'rails_helper'

RSpec.describe 'Notebook screen lock API', type: :request do
  let!(:account) { create(:account) }
  let!(:user) { create(:user, account: account, role: :agent) }
  let!(:other_user) { create(:user, account: account, role: :agent) }
  let(:headers) { user.create_new_auth_token }
  let(:notebook) { Notebook.for(user) }
  let!(:tab) { create(:notebook_tab, notebook: notebook, title: 'Plano secreto', content: 'Conteúdo reservado') }

  def parsed_body
    JSON.parse(response.body, symbolize_names: true)
  end

  def unlock_headers
    headers.merge('X-Notebook-Unlock' => notebook.reload.unlock_token)
  end

  before { notebook.change_password!('segredo1') }

  describe 'GET /api/v1/notebook' do
    it 'shows only that it is locked, with no title, body, excerpt or selection' do
      create(:notebook_tab, notebook: notebook, title: 'Arquivada secreta', content: 'Texto arquivado', closed_at: Time.current)
      notebook.update!(active_tab_id: tab.id)

      get '/api/v1/notebook', headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body.keys).to contain_exactly(:locked, :password_protected, :max_tabs, :max_notes,
                                                  :max_content_length, :max_title_length)
      expect(parsed_body[:locked]).to be(true)
      expect(response.body).not_to include('Plano', 'reservado', 'Arquivada', 'arquivado')
    end

    it 'shows the notes with a valid unlock token' do
      get '/api/v1/notebook', headers: unlock_headers, as: :json

      expect(parsed_body[:locked]).to be(false)
      expect(parsed_body[:password_protected]).to be(true)
      expect(parsed_body[:tabs].pluck(:title)).to eq(['Plano secreto'])
    end

    it 'locks again once the token expires' do
      token_headers = unlock_headers

      travel_to(61.minutes.from_now) do
        get '/api/v1/notebook', headers: token_headers, as: :json
      end

      expect(parsed_body[:locked]).to be(true)
      expect(response.body).not_to include('Plano secreto')
    end
  end

  describe 'POST /api/v1/notebook/unlock' do
    it 'returns a token for the right password' do
      post '/api/v1/notebook/unlock', params: { password: 'segredo1' }, headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(notebook.reload.unlocked_by?(parsed_body[:unlock_token])).to be(true)
    end

    it 'answers 401 marked as the notebook lock for a wrong password, exposing nothing' do
      post '/api/v1/notebook/unlock', params: { password: 'errada' }, headers: headers, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(parsed_body).to include(notebook_lock: true)
      expect(parsed_body).not_to have_key(:unlock_token)
      expect(response.body).not_to include('Plano secreto')
    end

    it 'is not available to API access tokens' do
      post '/api/v1/notebook/unlock', params: { password: 'segredo1' },
                                      headers: { api_access_token: user.access_token.token }, as: :json

      expect(response).to have_http_status(:forbidden)
      expect(parsed_body).not_to have_key(:unlock_token)
    end

    context 'with rate limiting enabled' do
      around do |example|
        enabled = Rack::Attack.enabled
        store = Rack::Attack.cache.store
        Rack::Attack.enabled = true
        Rack::Attack.cache.store = ActiveSupport::Cache::MemoryStore.new
        example.run
      ensure
        Rack::Attack.enabled = enabled
        Rack::Attack.cache.store = store
      end

      it 'answers 429 after 10 attempts in 5 minutes for the same user' do
        # Rack::Attack counts per fixed 5-minute window; a frozen clock keeps the
        # 11 slow requests from crossing a window boundary.
        freeze_time
        statuses = Array.new(11) do
          post '/api/v1/notebook/unlock', params: { password: 'errada' }, headers: headers,
                                          env: { 'REMOTE_ADDR' => '203.0.113.20' }, as: :json
          response.status
        end

        expect(statuses.first(10)).to all(eq(401))
        expect(statuses.last).to eq(429)
      end
    end
  end

  describe 'PUT /api/v1/notebook/password' do
    it 'changes the password with the current one and voids older tokens' do
      old_token_headers = unlock_headers

      put '/api/v1/notebook/password', params: { current_password: 'segredo1', password: 'segredo2' }, headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(notebook.reload.password_matches?('segredo2')).to be(true)
      get '/api/v1/notebook', headers: old_token_headers, as: :json
      expect(parsed_body[:locked]).to be(true)
    end

    it 'refuses to change it without the right current password' do
      put '/api/v1/notebook/password', params: { password: 'segredo2' }, headers: headers, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(parsed_body).to include(notebook_lock: true)
      expect(notebook.reload.password_matches?('segredo1')).to be(true)
    end

    it 'sets a first password without a current one and refuses a short one' do
      notebook.remove_password!

      put '/api/v1/notebook/password', params: { password: 'abc' }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_entity)

      put '/api/v1/notebook/password', params: { password: 'novasenha' }, headers: headers, as: :json
      expect(response).to have_http_status(:success)
      expect(notebook.reload.unlocked_by?(parsed_body[:unlock_token])).to be(true)
    end
  end

  describe 'DELETE /api/v1/notebook/password' do
    it 'needs the password and then brings back the unlocked notebook' do
      delete '/api/v1/notebook/password', params: { current_password: 'errada' }, headers: headers, as: :json
      expect(response).to have_http_status(:unauthorized)

      delete '/api/v1/notebook/password', params: { current_password: 'segredo1' }, headers: headers, as: :json
      expect(response).to have_http_status(:success)

      get '/api/v1/notebook', headers: headers, as: :json
      expect(parsed_body[:locked]).to be(false)
      expect(parsed_body[:tabs].pluck(:title)).to eq(['Plano secreto'])
    end
  end

  describe 'writes while locked' do
    let(:writes) do
      [
        [:patch, '/api/v1/notebook', { notebook: { active_tab_id: tab.id } }],
        [:post, '/api/v1/notebook_tabs', { notebook_tab: { title: 'Nova' } }],
        [:patch, "/api/v1/notebook_tabs/#{tab.id}", { notebook_tab: { content: 'Alterado' } }],
        [:post, "/api/v1/notebook_tabs/#{tab.id}/archive", {}],
        [:post, "/api/v1/notebook_tabs/#{tab.id}/reopen", {}],
        [:delete, "/api/v1/notebook_tabs/#{tab.id}", {}]
      ]
    end

    it 'refuses every write without the token with 401 and no data' do
      writes.each do |verb, path, params|
        public_send(verb, path, params: params, headers: headers, as: :json)

        expect(response).to have_http_status(:unauthorized), "#{verb} #{path}"
        expect(parsed_body).to include(notebook_lock: true)
        expect(response.body).not_to include('Plano secreto')
      end
      expect(tab.reload.content).to eq('Conteúdo reservado')
      expect(notebook.notes.count).to eq(1)
    end

    it 'accepts writes with the token' do
      patch "/api/v1/notebook_tabs/#{tab.id}", params: { notebook_tab: { content: 'Alterado' } }, headers: unlock_headers, as: :json

      expect(response).to have_http_status(:success)
      expect(tab.reload.content).to eq('Alterado')
    end

    it 'still answers 404 for a note of another user' do
      foreign_tab = create(:notebook_tab, notebook: Notebook.for(other_user))

      patch "/api/v1/notebook_tabs/#{foreign_tab.id}", params: { notebook_tab: { content: 'x' } }, headers: unlock_headers, as: :json

      expect(response).to have_http_status(:not_found)
      expect(foreign_tab.reload.content).to eq('Conteúdo')
    end
  end

  it 'keeps the passwords out of the logs' do
    filter = ActiveSupport::ParameterFilter.new(Rails.application.config.filter_parameters)

    expect(filter.filter('password' => 'segredo1', 'current_password' => 'segredo1').values).to all(eq('[FILTERED]'))
  end
end
