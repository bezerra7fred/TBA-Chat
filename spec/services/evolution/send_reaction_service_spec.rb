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
    previous = keys.index_with { |key| ENV[key] }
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
