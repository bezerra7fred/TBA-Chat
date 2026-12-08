require 'rails_helper'

RSpec.describe 'api/v1/models/_conversation', type: :view do
  it 'includes the Movidesk ticket in the account search payload' do
    conversation = create(:conversation, movidesk_ticket_number: 'MD-100')

    render partial: 'api/v1/models/conversation', formats: [:json], locals: { conversation: conversation }

    expect(JSON.parse(rendered)['movidesk_ticket_number']).to eq('MD-100')
  end

  it 'includes null when no ticket is linked' do
    conversation = create(:conversation)

    render partial: 'api/v1/models/conversation', formats: [:json], locals: { conversation: conversation }

    expect(JSON.parse(rendered)).to include('movidesk_ticket_number' => nil)
  end
end
