require 'rails_helper'

RSpec.describe MicrosoftTeams::GraphClient do
  subject(:client) { described_class.new(connection) }

  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:connection) { create(:personal_teams_connection, access_token: 'teams-token', ms_user_id: 'ms-user-1') }
  let(:chat_id) { '19:abc_def@thread.v2' }

  it 'calls Graph with the Teams token and short timeouts' do
    allow(HTTParty).to receive(:get).and_call_original
    stub_request(:get, "#{graph}/me/chats").with(headers: bearer('teams-token')).to_return(graph_json({ value: [] }))

    client.get('/me/chats')

    expect(HTTParty).to have_received(:get).with("#{graph}/me/chats", hash_including(open_timeout: 3, read_timeout: 8))
  end

  it 'only reaches the allowlisted chat paths' do
    ['/me/messages', '/me/mailFolders', '/users/someone/chats', '/chats/x/members', '/me/chats/a/b/c', '/teams'].each do |path|
      expect { client.get(path) }.to raise_error(ArgumentError), path
    end
    expect { client.post('/me/chats', {}) }.to raise_error(ArgumentError)
    expect { client.patch("/me/chats/#{chat_id}", {}) }.to raise_error(ArgumentError)
    expect(a_request(:any, /graph.microsoft.com/)).not_to have_been_made
  end

  it 'turns a timeout into a clear 504 error' do
    stub_request(:get, "#{graph}/me/chats").to_timeout

    expect { client.get('/me/chats') }.to raise_error(OutlookMail::GraphClient::Error, 'graph request failed (504 timeout)')
  end

  it 'follows next links of the own chat list or of the requested chat only' do
    stub_request(:get, /graph.microsoft.com/).to_return(graph_json({ value: [] }))

    client.get_link("#{graph}/me/chats?$skiptoken=a")
    client.get_link("#{graph}/users/ms-user-1/chats?$skiptoken=a")
    client.get_link("#{graph}/chats/#{CGI.escape(chat_id)}/messages?$skiptoken=a", chat_id: chat_id)

    [
      ["#{graph}/users/someone-else/chats?$skiptoken=a", nil],
      ["#{graph}/me/messages?$skiptoken=a", nil],
      ["#{graph}/chats/19:other@thread.v2/messages", chat_id],
      ['http://graph.microsoft.com/v1.0/me/chats', nil],
      ['https://graph.microsoft.com.evil.test/v1.0/me/chats', nil],
      ['https://user@graph.microsoft.com/v1.0/me/chats', nil]
    ].each do |link, chat|
      expect { client.get_link(link, chat_id: chat) }.to raise_error(OutlookMail::GraphClient::Error), link
    end
  end

  it 'rejects malformed ids before building a hosted content path' do
    expect(described_class.hosted_content_path(chat_id, '1615971548136', 'aWQ9eF8w+/=='))
      .to eq("/chats/#{chat_id}/messages/1615971548136/hostedContents/aWQ9eF8w%2B%2F%3D%3D/$value")
    expect { described_class.hosted_content_path('../me', '1', 'a') }.to raise_error(OutlookMail::GraphClient::NotFound)
    expect { described_class.hosted_content_path(chat_id, 'abc', 'a') }.to raise_error(OutlookMail::GraphClient::NotFound)
    expect { described_class.hosted_content_path(chat_id, '1', 'a/../b?c') }.to raise_error(OutlookMail::GraphClient::NotFound)
  end
end
