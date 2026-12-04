require 'rails_helper'

describe 'profile ui settings', type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  it 'persists sidebar_width and returns it on the next read' do
    put '/api/v1/profile',
        params: { profile: { ui_settings: { sidebar_width: 342 } } },
        as: :json

    expect(response).to have_http_status(:success)

    get '/api/v1/profile', as: :json

    expect(response).to have_http_status(:success)
    expect(response.parsed_body['ui_settings']['sidebar_width']).to eq(342)
  end
end
