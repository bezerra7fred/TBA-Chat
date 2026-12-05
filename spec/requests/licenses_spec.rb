require 'rails_helper'

RSpec.describe 'Public licenses page' do
  describe 'GET /licenses' do
    it 'renders the third-party notices without authentication' do
      get '/licenses'

      expect(response).to have_http_status(:ok)
      expect(response.body).to include('Licenças e créditos')
      expect(response.body).to include('Ruby gems')
      expect(response.body).to include('npm packages')
    end
  end

  describe 'GET /licenses/:document' do
    it 'serves a bundled license text' do
      get '/licenses/MIT'

      expect(response).to have_http_status(:ok)
      expect(response.media_type).to eq('text/plain')
      expect(response.body).to include('MIT License')
    end

    it 'serves the same text with the .txt suffix used by the notices links' do
      get '/licenses/MIT.txt'

      expect(response).to have_http_status(:ok)
      expect(response.media_type).to eq('text/plain')
    end

    it 'returns not found for an unknown document' do
      get '/licenses/does-not-exist'

      expect(response).to have_http_status(:not_found)
    end
  end
end
