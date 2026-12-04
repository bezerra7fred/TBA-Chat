require 'rails_helper'

describe Conversations::AssignmentService do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }
  let(:agent) { create(:user, account: account) }

  def group_conversation
    contact = create(:contact, account: account, identifier: '120363000000000000@g.us')
    create(:conversation, account: account, inbox: inbox, contact: contact)
  end

  it 'refuses to assign an agent to a group conversation' do
    conversation = group_conversation

    result = described_class.new(
      conversation: conversation,
      assignee_id: agent.id
    ).perform

    expect(result).to be(false)
    expect(conversation.reload.assignee).to be_nil
  end

  it 'refuses to assign an agent when the group JID is only on the contact inbox' do
    contact = create(:contact, account: account, identifier: nil)
    contact_inbox = create(:contact_inbox, inbox: inbox, contact: contact, source_id: '120363000000000000@g.us')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact, contact_inbox: contact_inbox)

    result = described_class.new(conversation: conversation, assignee_id: agent.id).perform

    expect(result).to be(false)
    expect(conversation.reload.assignee).to be_nil
  end

  it 'refuses to assign an agent bot to a group conversation' do
    conversation = group_conversation
    agent_bot = create(:agent_bot, account: account)

    result = described_class.new(
      conversation: conversation,
      assignee_id: agent_bot.id,
      assignee_type: 'AgentBot'
    ).perform

    expect(result).to be(false)
    expect(conversation.reload.ai_assignee).to be_nil
  end

  it 'still assigns a direct conversation' do
    contact = create(:contact, account: account, identifier: '5511999999999@s.whatsapp.net')
    conversation = create(:conversation, account: account, inbox: inbox, contact: contact)

    conversation.reload

    result = described_class.new(conversation: conversation, assignee_id: agent.id).perform

    expect(result).to eq(agent)
    expect(conversation.reload.assignee).to eq(agent)
  end
end

