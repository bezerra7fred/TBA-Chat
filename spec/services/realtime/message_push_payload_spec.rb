require 'rails_helper'

describe Realtime::MessagePushPayload do
  let!(:account) { create(:account) }
  let!(:inbox) { create(:inbox, account: account) }
  let!(:conversation) { create(:conversation, account: account, inbox: inbox) }
  let!(:contact) { create(:contact, account: account, name: 'Maria Cliente') }

  def build_message(content)
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     sender: contact, message_type: 'incoming', content: content)
  end

  describe '#payload' do
    it 'builds the sync payload with the full message when it fits a push' do
      message = build_message('Mensagem curta')

      payload = described_class.new(message: message).payload

      expect(payload[:type]).to eq('message_sync')
      expect(payload[:title]).to eq('Maria Cliente')
      expect(payload[:body]).to eq('Mensagem curta')
      expect(payload[:conversation_id]).to eq(conversation.display_id)
      expect(payload[:data][:message][:id]).to eq(message.id)
      expect(payload[:data][:needs_fetch]).to be_nil
    end

    it 'falls back to a fetch when the message does not fit the push limit' do
      message = build_message('a' * 5000)

      payload = described_class.new(message: message).payload
      serialized = JSON.generate(payload)

      expect(serialized.bytesize).to be <= described_class::MAX_PAYLOAD_BYTES
      expect(payload[:data][:message]).to be_nil
      expect(payload[:data][:needs_fetch]).to be(true)
      expect(payload[:data][:conversation_id]).to eq(conversation.display_id)
      expect(payload[:body].length).to be <= described_class::PREVIEW_LENGTH
    end

    it 'uses a generic body for attachment-only messages' do
      message = build_message('foto')
      allow(message).to receive(:content).and_return(nil)
      allow(message).to receive(:attachments)
        .and_return([instance_double(Attachment, push_event_data: { id: 1, file_type: 'image' })])

      payload = described_class.new(message: message).payload

      expect(payload[:body]).to eq('Anexo')
    end
  end
end
