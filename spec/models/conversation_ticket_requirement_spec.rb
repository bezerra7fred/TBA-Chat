require 'rails_helper'

# rubocop:disable RSpec/DescribeClass
RSpec.describe 'Conversation Movidesk ticket requirement' do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:conversation) { create(:conversation, account: account) }

  after { Current.reset }

  def enable_flag!
    account.enable_features!(:ticket_required_to_resolve)
  end

  it 'keeps the previous behavior when the flag is off' do
    Current.user = agent

    conversation.update!(status: :resolved)

    expect(conversation.reload.status).to eq('resolved')
  end

  it 'blocks a human resolution without a ticket when the flag is on' do
    enable_flag!
    Current.user = agent

    expect { conversation.update!(status: :resolved) }.to raise_error(ActiveRecord::RecordInvalid)
    expect(conversation.errors[:status]).to be_present
    expect(conversation.reload.status).to eq('open')
  end

  it 'allows the resolution once the ticket is linked' do
    enable_flag!
    Current.user = agent
    conversation.update!(movidesk_ticket_number: 'MD-123')

    conversation.update!(status: :resolved)

    expect(conversation.reload.status).to eq('resolved')
  end

  it 'exempts system writers that run without a human actor' do
    enable_flag!

    conversation.update!(status: :resolved)

    expect(conversation.reload.status).to eq('resolved')
  end

  it 'exempts automation rules marked in Current.executed_by' do
    enable_flag!
    Current.user = agent
    Current.executed_by = 'automation'

    conversation.update!(status: :resolved)

    expect(conversation.reload.status).to eq('resolved')
  end

  it 'exempts internal writers that opt out explicitly' do
    enable_flag!
    Current.user = agent
    conversation.skip_ticket_requirement = true

    conversation.update!(status: :resolved)

    expect(conversation.reload.status).to eq('resolved')
  end

  it 'allows creating a resolved conversation, as importers do' do
    enable_flag!
    Current.user = agent

    created = create(:conversation, account: account, status: :resolved)

    expect(created).to be_resolved
  end

  it 'lets muting a contact close the conversation without a ticket' do
    enable_flag!
    Current.user = agent

    conversation.mute!

    expect(conversation.reload.status).to eq('resolved')
    expect(conversation.contact.reload.blocked).to be(true)
  end
end
# rubocop:enable RSpec/DescribeClass
