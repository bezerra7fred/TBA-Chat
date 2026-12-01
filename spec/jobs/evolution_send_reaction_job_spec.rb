require 'rails_helper'

RSpec.describe EvolutionSendReactionJob do
  let(:account) { create(:account) }
  let(:provider) { 'evolution_api' }
  let(:channel) do
    create(:channel_api, account: account, additional_attributes: { 'provider' => provider })
  end
  let(:conversation) { create(:conversation, account: account, inbox: channel.inbox) }
  let(:message) do
    create(:message, account: account, inbox: channel.inbox, conversation: conversation,
                     source_id: 'WAID:ABC123')
  end

  describe '#perform' do
    it 'delegates an Evolution inbox reaction to the service' do
      service = instance_double(Evolution::SendReactionService, perform: true)
      expect(Evolution::SendReactionService)
        .to receive(:new).with(message: message, emoji: '👍').and_return(service)

      described_class.perform_now(message.id, '👍')
    end

    it 'accepts the legacy evolution provider' do
      channel.update!(additional_attributes: { 'provider' => 'evolution' })
      service = instance_double(Evolution::SendReactionService, perform: true)
      expect(Evolution::SendReactionService).to receive(:new).and_return(service)

      described_class.perform_now(message.id, '👍')
    end

    it 'skips an API inbox without an Evolution provider' do
      channel.update!(additional_attributes: { 'provider' => 'custom' })
      expect(Evolution::SendReactionService).not_to receive(:new)

      described_class.perform_now(message.id, '👍')
    end

    it 'skips a non-API inbox' do
      whatsapp_channel = create(:channel_whatsapp, account: account)
      whatsapp_conversation = create(:conversation, account: account, inbox: whatsapp_channel.inbox)
      whatsapp_message = create(:message, account: account, inbox: whatsapp_channel.inbox,
                                          conversation: whatsapp_conversation, source_id: 'WAID:ABC123')
      expect(Evolution::SendReactionService).not_to receive(:new)

      described_class.perform_now(whatsapp_message.id, '👍')
    end

    it 'ignores a message that no longer exists' do
      expect(Evolution::SendReactionService).not_to receive(:new)

      described_class.perform_now(0, '👍')
    end
  end
end
