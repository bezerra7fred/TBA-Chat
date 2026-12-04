require 'rails_helper'

describe Conversation, '#group_conversation?' do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }

  it 'is true when the contact identifier is a WhatsApp group JID' do
    contact = create(:contact, account: account, identifier: '120363000000000000@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact)

    expect(conversation.group_conversation?).to be(true)
  end

  it 'ignores the case of the identifier' do
    contact = create(:contact, account: account, identifier: '120363000000000000@G.US')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact)

    expect(conversation.group_conversation?).to be(true)
  end

  it 'is false for a direct conversation' do
    contact = create(:contact, account: account, identifier: '5511999999999@s.whatsapp.net')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact)

    expect(conversation.group_conversation?).to be(false)
  end

  it 'is true when the group JID lives only on the contact inbox' do
    contact = create(:contact, account: account, identifier: nil)
    contact_inbox = create(:contact_inbox, inbox: inbox, contact: contact, source_id: '120363000000000002@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact, contact_inbox: contact_inbox)

    expect(conversation.group_conversation?).to be(true)
  end

  it 'is false for a direct contact inbox source id' do
    contact = create(:contact, account: account, identifier: nil)
    contact_inbox = create(:contact_inbox, inbox: inbox, contact: contact, source_id: '5511999999999@s.whatsapp.net')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact, contact_inbox: contact_inbox)

    expect(conversation.group_conversation?).to be(false)
  end

  it 'does not flip the status of a group conversation' do
    contact = create(:contact, account: account, identifier: '120363000000000000@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact, status: :open)

    expect(conversation.toggle_status).to be(false)
    expect(conversation.reload.status).to eq('open')
  end
end
