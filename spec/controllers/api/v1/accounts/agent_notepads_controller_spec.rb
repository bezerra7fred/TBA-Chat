require 'rails_helper'

RSpec.describe 'Agent notepad API', type: :request do
  let!(:account) { create(:account) }
  let!(:agent) { create(:user, account: account, role: :agent) }
  let!(:other_agent) { create(:user, account: account, role: :agent) }

  describe 'GET /api/v1/accounts/{account.id}/agent_notepad' do
    it 'returns unauthorized without authentication' do
      get "/api/v1/accounts/#{account.id}/agent_notepad"

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns an empty notepad for an agent who never saved one' do
      get "/api/v1/accounts/#{account.id}/agent_notepad",
          headers: agent.create_new_auth_token,
          as: :json

      expect(response).to have_http_status(:success)
      expect(JSON.parse(response.body, symbolize_names: true)[:content]).to eq('')
    end

    it 'never exposes another agent notepad' do
      create(:agent_notepad, account: account, user: other_agent, content: 'Segredo do outro')

      get "/api/v1/accounts/#{account.id}/agent_notepad",
          headers: agent.create_new_auth_token,
          as: :json

      body = JSON.parse(response.body, symbolize_names: true)
      expect(response).to have_http_status(:success)
      expect(body[:content]).to eq('')
      expect(body[:content]).not_to include('Segredo')
    end
  end

  describe 'tenant access' do
    it 'rejects an agent from another account without creating a notepad' do
      other_account = create(:account)
      foreign_agent = create(:user, account: other_account, role: :agent)

      expect do
        put "/api/v1/accounts/#{account.id}/agent_notepad",
            params: { agent_notepad: { content: 'Tentativa de outro tenant' } },
            headers: foreign_agent.create_new_auth_token,
            as: :json
      end.not_to change(AgentNotepad, :count)

      expect(response).to have_http_status(:unauthorized)
      expect(AgentNotepad.find_by(account: account, user: foreign_agent)).to be_nil
    end
  end

  describe 'parameter logging' do
    it 'filters the notepad body out of the request log' do
      filter = ActiveSupport::ParameterFilter.new(
        Rails.application.config.filter_parameters
      )

      filtered = filter.filter(
        'agent_notepad' => { 'content' => 'Segredo do atendente' }
      )

      expect(filtered.to_s).not_to include('Segredo do atendente')
    end
  end

  describe 'PUT /api/v1/accounts/{account.id}/agent_notepad' do
    it 'returns unauthorized without authentication' do
      put "/api/v1/accounts/#{account.id}/agent_notepad",
          params: { agent_notepad: { content: 'Rascunho' } },
          as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'saves the notepad for the signed-in agent only' do
      put "/api/v1/accounts/#{account.id}/agent_notepad",
          params: { agent_notepad: { content: 'Ligar de volta amanhã' } },
          headers: agent.create_new_auth_token,
          as: :json

      expect(response).to have_http_status(:success)
      expect(JSON.parse(response.body, symbolize_names: true)[:content]).to eq('Ligar de volta amanhã')

      saved = AgentNotepad.find_by(account: account, user: agent)
      expect(saved.content).to eq('Ligar de volta amanhã')
      expect(AgentNotepad.find_by(account: account, user: other_agent)).to be_nil
    end

    it 'updates the same row on the next save' do
      put "/api/v1/accounts/#{account.id}/agent_notepad",
          params: { agent_notepad: { content: 'Primeiro' } },
          headers: agent.create_new_auth_token,
          as: :json
      put "/api/v1/accounts/#{account.id}/agent_notepad",
          params: { agent_notepad: { content: 'Segundo' } },
          headers: agent.create_new_auth_token,
          as: :json

      expect(response).to have_http_status(:success)
      expect(AgentNotepad.where(account: account, user: agent).count).to eq(1)
      expect(AgentNotepad.find_by(account: account, user: agent).content).to eq('Segundo')
    end
  end
end
