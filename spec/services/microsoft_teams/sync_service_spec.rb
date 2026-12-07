require 'rails_helper'

RSpec.describe MicrosoftTeams::SyncService do
  subject(:sync) { described_class.new(connection).perform }

  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:connection) { create(:personal_teams_connection, access_token: 'teams-token', ms_user_id: 'me-id') }
  let(:user) { connection.user }
  let(:list_query) do
    { '$expand' => 'lastMessagePreview', '$top' => '50', '$orderby' => 'lastMessagePreview/createdDateTime desc' }
  end

  def chat_entry(id, type: 'oneOnOne', updated: '2026-12-07T10:00:00Z', preview: {})
    {
      id: id, chatType: type, topic: nil, lastUpdatedDateTime: updated,
      viewpoint: { lastMessageReadDateTime: '2026-12-07T09:00:00Z' },
      lastMessagePreview: {
        id: '1', createdDateTime: '2026-12-07T10:00:00Z', isDeleted: false, messageType: 'message',
        body: { contentType: 'html', content: '<p>Proposta <b>confidencial</b> <emoji alt="🙂"></emoji></p>' },
        from: { user: { id: 'other-id', displayName: 'Pessoa' } }
      }.merge(preview)
    }
  end

  def stub_list(*entries)
    stub_request(:get, "#{graph}/me/chats").with(query: list_query, headers: bearer('teams-token'))
                                           .to_return(graph_json({ value: entries }))
  end

  def stub_members(id)
    stub_request(:get, "#{graph}/me/chats/#{id}/members")
      .to_return(graph_json({ value: [{ userId: 'me-id', displayName: 'Eu' }, { userId: 'other-id', displayName: 'Pessoa' }] }))
  end

  it 'stores chat metadata and an encrypted plain text preview, skipping meeting chats' do
    stub_list(chat_entry('19:one@thread.v2'), chat_entry('19:group@thread.v2', type: 'group'),
              chat_entry('19:meeting@thread.v2', type: 'meeting'))
    stub_members('19:one@thread.v2')
    stub_members('19:group@thread.v2')

    expect(sync.to_h).to include(chats: 2, created: 2, members_fetched: 2)

    chat = user.teams_chats.find_by!(graph_id: '19:one@thread.v2')
    expect(chat).to have_attributes(last_message_preview: 'Proposta confidencial 🙂', last_message_from_me: false)
    expect(chat.title('me-id')).to eq('Pessoa')
    expect(chat).to be_unread
    expect(user.teams_chats.where(graph_id: '19:meeting@thread.v2')).to be_empty
    expect(connection.reload).to be_connected
  end

  it 'keeps preview and members encrypted at rest and never reads message bodies' do
    stub_list(chat_entry('19:one@thread.v2'))
    stub_members('19:one@thread.v2')
    sync

    chat = user.teams_chats.find_by!(graph_id: '19:one@thread.v2')
    expect(chat.read_attribute_before_type_cast('last_message_preview')).not_to include('confidencial')
    expect(chat.read_attribute_before_type_cast('members')).not_to include('Pessoa')
    expect(a_request(:get, %r{/messages})).not_to have_been_made
  end

  it 'fetches members again only when the chat changed' do
    stub_list(chat_entry('19:one@thread.v2'))
    members = stub_members('19:one@thread.v2')
    described_class.new(connection).perform
    described_class.new(connection).perform

    expect(members).to have_been_made.once

    stub_list(chat_entry('19:one@thread.v2', updated: '2026-12-07T11:00:00Z'))
    described_class.new(connection).perform
    expect(members).to have_been_made.twice
  end

  it 'shows no text for deleted or system messages and recognises my own last message' do
    stub_list(chat_entry('19:one@thread.v2', preview: { isDeleted: true }),
              chat_entry('19:two@thread.v2', preview: { from: { user: { id: 'me-id' } } }))
    stub_members('19:one@thread.v2')
    stub_members('19:two@thread.v2')
    sync

    expect(user.teams_chats.find_by!(graph_id: '19:one@thread.v2').last_message_preview).to be_nil
    mine = user.teams_chats.find_by!(graph_id: '19:two@thread.v2')
    expect(mine.last_message_from_me).to be(true)
    expect(mine).not_to be_unread
  end

  it 'keeps the local data when Graph fails' do
    chat = create(:teams_chat, user: user, graph_id: '19:one@thread.v2', last_message_preview: 'Antes')
    stub_request(:get, "#{graph}/me/chats").with(query: list_query).to_return(graph_json({}, status: 500))

    expect { sync }.to raise_error(OutlookMail::GraphClient::Error)
    expect(chat.reload.last_message_preview).to eq('Antes')
  end
end
