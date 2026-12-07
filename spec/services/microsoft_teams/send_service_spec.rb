require 'rails_helper'

RSpec.describe MicrosoftTeams::SendService do
  let(:graph) { OutlookMailHelpers::GRAPH }
  let(:connection) { create(:personal_teams_connection, access_token: 'teams-token', ms_user_id: 'me-id') }
  let(:user) { connection.user }
  let(:chat) { create(:teams_chat, user: user, graph_id: '19:one@thread.v2', last_message_at: 1.hour.ago) }
  let(:post_url) { "#{graph}/chats/19:one@thread.v2/messages" }
  let(:client_ref) { SecureRandom.uuid }

  def send_text(text = 'Olá, tudo bem?', ref: client_ref)
    described_class.new(connection, chat).call(client_ref: ref, text: text)
  end

  it 'posts once as plain text, records the outcome without the text and updates the preview' do
    post = stub_request(:post, post_url)
           .with(body: { body: { contentType: 'text', content: 'Olá, tudo bem?' } }.to_json, headers: bearer('teams-token'))
           .to_return(graph_json({ id: '1700000000001', createdDateTime: Time.current.iso8601 }, status: 201))

    message = send_text

    expect(message).to be_sent
    expect(message.graph_id).to eq('1700000000001')
    expect(message.attributes.values.map(&:to_s).join).not_to include('tudo bem')
    expect(chat.reload).to have_attributes(last_message_preview: 'Olá, tudo bem?', last_message_from_me: true)
    expect(post).to have_been_made.once
  end

  it 'never posts twice for the same client_ref' do
    post = stub_request(:post, post_url).to_return(graph_json({ id: '1' }, status: 201))

    first = send_text
    second = send_text

    expect(second).to eq(first)
    expect(post).to have_been_made.once
  end

  it 'refuses a client_ref reused for another text or chat' do
    stub_request(:post, post_url).to_return(graph_json({ id: '1' }, status: 201))
    send_text
    other_chat = create(:teams_chat, user: user)

    expect { send_text('Outro texto') }.to raise_error(described_class::ClientRefConflict)
    expect { described_class.new(connection, other_chat).call(client_ref: client_ref, text: 'Olá, tudo bem?') }
      .to raise_error(described_class::ClientRefConflict)
  end

  it 'validates the client_ref and the text before posting' do
    expect { send_text(ref: 'not-a-uuid') }.to raise_error(described_class::InvalidMessage)
    expect { send_text('   ') }.to raise_error(described_class::InvalidMessage)
    expect { send_text('a' * 4001) }.to raise_error(described_class::InvalidMessage)
    expect(a_request(:post, post_url)).not_to have_been_made
  end

  {
    'timeout' => %w[uncertain timeout], 500 => %w[uncertain graph_500], 503 => %w[uncertain graph_503],
    504 => %w[uncertain graph_504], 403 => %w[failed permission], 404 => %w[failed not_found], 400 => %w[failed graph_400]
  }.each do |answer, (status, code)|
    it "makes exactly one attempt and ends #{status} (#{code}) after #{answer}" do
      stub = stub_request(:post, post_url)
      post = answer == 'timeout' ? stub.to_timeout : stub.to_return(graph_json({}, status: answer))

      message = send_text

      expect(message).to have_attributes(status: status, error_code: code)
      expect(post).to have_been_made.once
    end
  end

  it 'fails a throttled send with the time Teams asked to wait' do
    freeze_time do
      stub_request(:post, post_url).to_return(graph_json({}, status: 429, headers: { 'Retry-After' => '42' }))

      expect(send_text).to have_attributes(status: 'failed', error_code: 'throttled', retry_at: 42.seconds.from_now)
    end
  end

  it 'fails without posting when the connection expired' do
    connection.update!(status: :expired)

    expect(send_text).to have_attributes(status: 'failed', error_code: 'connection_expired')
    expect(a_request(:post, post_url)).not_to have_been_made
  end

  describe '.resolve_uncertain' do
    let!(:outgoing) do
      create(:teams_outgoing_message, user: user, teams_chat: chat, status: :uncertain, content_digest: TeamsOutgoingMessage.digest('Olá  mundo'))
    end

    def graph_message(id, text, from: 'me-id', at: Time.current)
      { 'id' => id, 'createdDateTime' => at.iso8601, 'messageType' => 'message',
        'from' => { 'user' => { 'id' => from } }, 'body' => { 'contentType' => 'html', 'content' => "<p>#{text}</p>" } }
    end

    it 'marks the message sent when my matching message shows up in the thread' do
      described_class.resolve_uncertain(chat, [graph_message('9', 'Olá mundo')], 'me-id')

      expect(outgoing.reload).to have_attributes(status: 'sent', graph_id: '9')
    end

    it 'keeps it uncertain for another author, another text or an older message' do
      described_class.resolve_uncertain(chat, [graph_message('7', 'Olá mundo', from: 'other-id'), graph_message('8', 'Oi'),
                                               graph_message('9', 'Olá mundo', at: 1.hour.ago)], 'me-id')

      expect(outgoing.reload).to be_uncertain
    end

    it 'turns a pending row left behind by a crash into uncertain' do
      stale = create(:teams_outgoing_message, user: user, teams_chat: chat, status: :pending, created_at: 5.minutes.ago)

      described_class.resolve_uncertain(chat, [], 'me-id')

      expect(stale.reload).to be_uncertain
    end
  end
end
