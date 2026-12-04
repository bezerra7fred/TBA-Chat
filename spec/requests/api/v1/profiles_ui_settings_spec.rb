require 'rails_helper'

describe 'profile ui settings', type: :request do
  let(:user) { create(:user) }
  let(:headers) { user.create_new_auth_token }

  it 'persists sidebar_width and returns it on the next read' do
    put '/api/v1/profile',
        params: { profile: { ui_settings: { sidebar_width: 342 } } },
        headers: headers,
        as: :json

    expect(response).to have_http_status(:success)

    get '/api/v1/profile', headers: headers, as: :json

    expect(response).to have_http_status(:success)
    expect(response.parsed_body['ui_settings']['sidebar_width']).to eq(342)
  end
end
