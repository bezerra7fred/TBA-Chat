require 'rails_helper'

RSpec.describe Evolution::SendReactionService do
  let(:account) { create(:account) }
  let(:channel) do
    create(:channel_api, account: account, additional_attributes: { 'provider' => 'evolution_api' })
  end
  let(:inbox) { channel.inbox }
  let(:contact) { create(:contact, account: account, identifier: '5511999999999@s.whatsapp.net') }
  let(:conversation) { create(:conversation, account: account, inbox: inbox, contact: contact) }
  let(:message) do
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     source_id: 'WAID:ABC123', message_type: 'incoming')
  end
  let(:endpoint) { 'http://evolution.test/message/sendReaction/whatsapp' }

  around do |example|
    keys = %w[EVOLUTION_API_URL EVOLUTION_INSTANCE EVOLUTION_API_KEY]
    previous = keys.index_with { |key| ENV.fetch(key, nil) }
    ENV['EVOLUTION_API_URL'] = 'http://evolution.test'
    ENV['EVOLUTION_INSTANCE'] = 'whatsapp'
    ENV['EVOLUTION_API_KEY'] = 'test-key'
    example.run
  ensure
    keys.each { |key| previous[key].nil? ? ENV.delete(key) : ENV[key] = previous[key] }
  end

  describe '#perform' do
    it 'sends the reaction with the target WhatsApp message key' do
      request = stub_request(:post, endpoint)
                .with(
                  body: {
                    key: {
                      remoteJid: '5511999999999@s.whatsapp.net',
                      fromMe: false,
                      id: 'ABC123'
                    },
                    reaction: '👍'
                  },
                  headers: { 'apikey' => 'test-key', 'Content-Type' => 'application/json' }
                )
                .to_return(status: 201, body: '{}')

      expect(described_class.new(message: message, emoji: '👍').perform).to be(true)
      expect(request).to have_been_requested.once
    end

    it 'removes the reaction with an empty reaction field' do
      request = stub_request(:post, endpoint)
                .with(body: hash_including(reaction: ''))
                .to_return(status: 201, body: '{}')

      expect(described_class.new(message: message, emoji: '').perform).to be(true)
      expect(request).to have_been_requested.once
    end

    it 'builds the JID from the phone when identifier and source_id are not WhatsApp JIDs' do
      contact.update!(identifier: nil, phone_number: '+5563981129099')
      conversation.contact_inbox.update!(source_id: 'a9f0876e-b5db-4d25-bf10-8b3af503db3b')

      payload = described_class.new(message: message, emoji: '👍').payload

      expect(payload[:key][:remoteJid]).to eq('5563981129099@s.whatsapp.net')
    end

    it 'prefers the phone JID over a LID identifier' do
      contact.update!(identifier: '123456789@lid', phone_number: '+5563981129099')

      payload = described_class.new(message: message, emoji: '👍').payload

      expect(payload[:key][:remoteJid]).to eq('5563981129099@s.whatsapp.net')
    end

    it 'keeps the group JID from the contact inbox' do
      contact.update!(identifier: nil, phone_number: nil)
      conversation.contact_inbox.update!(source_id: '120363000000000001@g.us')

      payload = described_class.new(message: message, emoji: '👍').payload

      expect(payload[:key][:remoteJid]).to eq('120363000000000001@g.us')
    end

    it 'skips a message without a WhatsApp source id' do
      message.update!(source_id: nil)

      expect(described_class.new(message: message, emoji: '👍').perform).to be(false)
      expect(a_request(:post, endpoint)).not_to have_been_made
    end

    it 'reports a network failure without raising' do
      stub_request(:post, endpoint).to_timeout

      expect(described_class.new(message: message, emoji: '👍').perform).to be(false)
    end
  end
end
