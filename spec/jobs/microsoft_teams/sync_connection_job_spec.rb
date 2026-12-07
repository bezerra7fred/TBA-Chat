require 'rails_helper'

RSpec.describe MicrosoftTeams::SyncConnectionJob do
  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:connection) { create(:personal_teams_connection, access_token: 'teams-token') }

  it 'syncs the chat list once per run' do
    list = stub_request(:get, "#{graph}/me/chats").with(query: hash_including('$expand' => 'lastMessagePreview'))
                                                  .to_return(graph_json({ value: [] }))

    described_class.perform_now(connection.id)

    expect(list).to have_been_made.once
    expect(connection.reload.last_sync_at).to be_present
  end

  it 'backs off after Retry-After when Graph throttles' do
    stub_request(:get, "#{graph}/me/chats").with(query: hash_including({}))
                                           .to_return(graph_json({}, status: 429, headers: { 'Retry-After' => '60' }))

    described_class.perform_now(connection.id)

    expect(described_class.backing_off?(connection.id)).to be(true)
    expect(connection.reload).to be_connected
  end

  it 'marks the connection in error and backs off on failures' do
    stub_request(:get, "#{graph}/me/chats").with(query: hash_including({})).to_return(graph_json({}, status: 500))

    described_class.perform_now(connection.id)

    expect(connection.reload).to have_attributes(status: 'error', last_error_code: 'graph_500')
    expect(described_class.backing_off?(connection.id)).to be(true)
  end

  it 'skips expired connections' do
    connection.update!(status: :expired)

    described_class.perform_now(connection.id)

    expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
  end
end
