require 'rails_helper'

describe 'GET /manifest.json', type: :request do
  it 'serves the TBA manifest derived from the branding source' do
    get '/manifest.json'

    expect(response).to have_http_status(:ok)
    expect(response.media_type).to eq('application/manifest+json')

    body = JSON.parse(response.body) # rubocop:disable Rails/ResponseParsedBody
    expect(body['name']).to eq('TBA Chat')
    expect(body['short_name']).to eq('TBA Chat')
    expect(body['theme_color']).to eq('#050810')
    expect(body['background_color']).to eq('#050810')
    expect(body['icons'].map { |icon| icon['src'] }).to include(a_string_starting_with('/brand-assets/tba-favicon-192x192.png'))
    expect(body['icons'].select { |icon| icon['purpose'] == 'any' }.map { |icon| icon['sizes'] }).to include('192x192', '512x512')
    expect(body['icons'].select { |icon| icon['purpose'] == 'monochrome' }.map { |icon| icon['src'] })
      .to all(a_string_starting_with('/brand-assets/tba-favicon-badge-'))
  end
end

describe 'brand icon files', type: :request do
  it 'serves the requested legacy icon paths with the new artwork' do
    %w[/favicon.ico /apple-touch-icon.png /apple-touch-icon-precomposed.png].each do |path|
      get path

      expect(response).to have_http_status(:ok), "#{path} returned #{response.status}"
      expect(response.body.bytesize).to be_positive, "#{path} is empty"
    end
  end
end
