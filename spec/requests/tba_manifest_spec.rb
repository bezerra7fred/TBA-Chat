require 'rails_helper'

describe 'GET /manifest.json', type: :request do
  it 'serves the TBA manifest derived from the branding source' do
    get '/manifest.json'

    expect(response).to have_http_status(:ok)
    expect(response.media_type).to eq('application/manifest+json')

    body = JSON.parse(response.body) # rubocop:disable Rails/ResponseParsedBody
    expect(body['name']).to eq('TBA Chat')
    expect(body['short_name']).to eq('TBA Chat')
    expect(body['icons'].map { |icon| icon['src'] }).to include('/brand-assets/tba-favicon-192x192.png')
  end
end
