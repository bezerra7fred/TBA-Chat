require 'rails_helper'

RSpec.describe Conversation do
  let(:conversation) { create(:conversation) }

  describe 'Movidesk ticket number' do
    [nil, 'MD-123', '000123', 'x' * 32].each do |value|
      it "accepts #{value.inspect}" do
        conversation.movidesk_ticket_number = value
        expect(conversation).to be_valid
      end
    end

    ['', 'x' * 33, 'MD 123', "MD\t123", "MD\n123", "MD\u00a0123", "MD\u0000123"].each do |value|
      it "rejects #{value.inspect}" do
        conversation.movidesk_ticket_number = value
        expect(conversation).not_to be_valid
        expect(conversation.errors[:movidesk_ticket_number]).to be_present
      end
    end

    it 'defaults to null and has an account-scoped non-unique index' do
      column = described_class.columns_hash.fetch('movidesk_ticket_number')
      expect(column.default).to be_nil
      expect(column.null).to be(true)
      expect(column.limit).to eq(32)
      expect(described_class.connection.index_exists?(:conversations, [:account_id, :movidesk_ticket_number], unique: false)).to be(true)
    end

    it 'allows the same ticket on different conversations' do
      conversation.update!(movidesk_ticket_number: 'MD-123')
      other = create(:conversation, account: conversation.account, movidesk_ticket_number: 'MD-123')
      expect(other.reload.movidesk_ticket_number).to eq('MD-123')
    end

    it 'dispatches an update when the ticket changes' do
      conversation
      allow(Rails.configuration.dispatcher).to receive(:dispatch)

      conversation.update!(movidesk_ticket_number: 'MD-123')

      expect(Rails.configuration.dispatcher).to have_received(:dispatch)
        .with(described_class::CONVERSATION_UPDATED, kind_of(Time), hash_including(conversation: conversation))
    end
  end
end
