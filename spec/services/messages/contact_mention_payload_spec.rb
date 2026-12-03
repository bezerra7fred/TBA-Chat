require 'rails_helper'

describe Messages::ContactMentionPayload do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }
  let(:conversation) { create(:conversation, account: account, inbox: inbox) }
  let(:contact) { create(:contact, account: account, name: 'Aliatan Kanzler', phone_number: '+554799554804') }

  def message_with(attributes)
    build(:message, account: account, inbox: inbox, conversation: conversation,
                    message_type: :outgoing, sender: create(:user, account: account),
                    content: 'Oi @Aliatan Kanzler, tudo bem?',
                    content_attributes: attributes)
  end

  it 'builds the JID and the number token for a mentioned contact' do
    payload = described_class.new(message: message_with('mentioned_contact_ids' => [contact.id])).perform

    expect(payload[:jids]).to eq(['554799554804@s.whatsapp.net'])
    expect(payload[:text]).to eq('Oi @554799554804, tudo bem?')
  end

  it 'ignores ids that are not contacts of the account' do
    other = create(:contact, account: create(:account), phone_number: '+551190000000')

    payload = described_class.new(message: message_with('mentioned_contact_ids' => [other.id])).perform

    expect(payload).to be_nil
  end

  it 'is empty without mentioned contacts' do
    expect(described_class.new(message: message_with({})).perform).to be_nil
  end

  it 'builds the JID and the number token for an unsaved participant' do
    message = message_with(
      'mentioned_contact_phones' => [{ 'phone' => '5511944443333', 'name' => 'Fulano' }]
    )
    message.content = 'Oi @Fulano, tudo bem?'

    payload = described_class.new(message: message).perform

    expect(payload[:jids]).to eq(['5511944443333@s.whatsapp.net'])
    expect(payload[:text]).to eq('Oi @5511944443333, tudo bem?')
  end

  it 'ignores an invalid phone and keeps the saved contact JID' do
    message = message_with(
      'mentioned_contact_ids' => [contact.id],
      'mentioned_contact_phones' => [{ 'phone' => '123', 'name' => 'Curto' }]
    )

    payload = described_class.new(message: message).perform

    expect(payload[:jids]).to eq(['554799554804@s.whatsapp.net'])
  end
end
