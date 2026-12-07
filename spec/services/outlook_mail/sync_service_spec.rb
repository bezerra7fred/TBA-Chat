require 'rails_helper'

RSpec.describe OutlookMail::SyncService do
  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:connection) { create(:personal_outlook_connection, access_token: 'tok') }
  let(:user) { connection.user }
  let(:inbox_delta_link) { "#{graph}/me/mailFolders/inbox/messages/delta?$deltatoken=inbox-1" }

  def message(id, read: false, subject: 'Pedido 42')
    {
      id: id, subject: subject, isRead: read, hasAttachments: true, bodyPreview: 'Resumo curto',
      receivedDateTime: '2026-12-06T10:00:00Z', from: { emailAddress: { name: 'Cliente', address: 'cliente@example.test' } },
      body: { content: '<p>corpo completo que não pode ir ao banco</p>' }
    }
  end

  def stub_initial_deltas(inbox_items)
    OutlookMail::Folders::KEYS.each do |folder|
      items = folder == 'inbox' ? inbox_items : []
      stub_request(:get, "#{graph}/me/mailFolders/#{folder}/messages/delta")
        .with(query: hash_including('$select' => described_class::SELECT, '$orderby' => 'receivedDateTime desc'))
        .to_return(graph_json({ value: items, '@odata.deltaLink': "#{graph}/me/mailFolders/#{folder}/messages/delta?$deltatoken=#{folder}-1" }))
    end
  end

  def stub_unread_counts(inbox: 3)
    OutlookMail::Folders::KEYS.each do |folder|
      stub_request(:get, "#{graph}/me/mailFolders/#{folder}").with(query: { '$select' => 'unreadItemCount' })
                                                             .to_return(graph_json({ unreadItemCount: folder == 'inbox' ? inbox : 0 }))
    end
  end

  it 'runs the initial delta with a minimal select and stores listing fields only' do
    stub_initial_deltas([message('AAMkA1')])
    stub_unread_counts(inbox: 3)

    result = described_class.new(connection).perform

    item = user.outlook_mail_items.find_by!(graph_id: 'AAMkA1')
    expect(item).to have_attributes(folder: 'inbox', subject: 'Pedido 42', from_address: 'cliente@example.test',
                                    preview: 'Resumo curto', is_read: false, has_attachments: true)
    expect(OutlookMailItem.column_names.grep(/body/)).to be_empty
    expect(user.outlook_sync_states.find_by(folder: 'inbox').delta_link).to eq(inbox_delta_link)
    expect(user.outlook_sync_states.find_by(folder: 'inbox').unread_count).to eq(3)
    expect(connection.reload.last_sync_at).to be_present
    expect(result.upserted).to eq(1)
    expect(a_request(:get, /delta/).with(query: hash_including('$filter' => /\AreceivedDateTime ge /))).to have_been_made.times(4)
  end

  it 'continues from the stored delta link, applies changes and removals and updates the badge count' do
    create(:outlook_mail_item, user: user, graph_id: 'AAMkOld', folder: 'inbox')
    create(:outlook_mail_item, user: user, graph_id: 'AAMkA1', folder: 'inbox', is_read: false)
    OutlookMail::Folders::KEYS.each do |folder|
      link = "#{graph}/me/mailFolders/#{folder}/messages/delta?$deltatoken=#{folder}-1"
      user.outlook_sync_states.create!(folder: folder, delta_link: link)
      changes = folder == 'inbox' ? [message('AAMkA1', read: true), { id: 'AAMkOld', '@removed': { reason: 'deleted' } }] : []
      stub_request(:get, link).to_return(graph_json({ value: changes, '@odata.deltaLink': "#{link}-next" }))
    end
    stub_unread_counts(inbox: 0)

    described_class.new(connection).perform

    expect(user.outlook_mail_items.pluck(:graph_id)).to eq(['AAMkA1'])
    expect(user.outlook_mail_items.first.is_read).to be(true)
    expect(user.outlook_sync_states.find_by(folder: 'inbox').delta_link).to eq("#{inbox_delta_link}-next")
    expect(user.outlook_sync_states.find_by(folder: 'inbox').unread_count).to eq(0)
  end

  it 'follows next links page by page' do
    first_page = { value: [message('AAMkP1')], '@odata.nextLink': "#{graph}/me/mailFolders/inbox/messages/delta?$skiptoken=page-2" }
    stub_initial_deltas([])
    stub_request(:get, "#{graph}/me/mailFolders/inbox/messages/delta")
      .with(query: hash_including('$select' => described_class::SELECT)).to_return(graph_json(first_page))
    stub_request(:get, "#{graph}/me/mailFolders/inbox/messages/delta?$skiptoken=page-2")
      .to_return(graph_json({ value: [message('AAMkP2')], '@odata.deltaLink': inbox_delta_link }))
    stub_unread_counts

    described_class.new(connection).perform

    expect(user.outlook_mail_items.pluck(:graph_id)).to contain_exactly('AAMkP1', 'AAMkP2')
    expect(user.outlook_sync_states.find_by(folder: 'inbox').delta_link).to eq(inbox_delta_link)
  end

  it 'restarts a folder whose delta token expired' do
    create(:outlook_mail_item, user: user, graph_id: 'AAMkStale', folder: 'inbox')
    user.outlook_sync_states.create!(folder: 'inbox', delta_link: inbox_delta_link)
    stub_request(:get, inbox_delta_link).to_return(graph_json({ error: { code: 'syncStateNotFound' } }, status: 410))
    stub_initial_deltas([])
    stub_unread_counts

    described_class.new(connection).perform

    expect(user.outlook_mail_items).to be_empty
    expect(user.outlook_sync_states.find_by(folder: 'inbox').delta_link).to be_nil
  end

  it 'surfaces throttling with the Retry-After value' do
    stub_request(:get, /delta/).to_return(graph_json({ error: { code: 'TooManyRequests' } }, status: 429, headers: { 'Retry-After' => '17' }))

    expect { described_class.new(connection).perform }
      .to raise_error(OutlookMail::GraphClient::Throttled) { |error| expect(error.retry_after).to eq(17) }
  end
end
