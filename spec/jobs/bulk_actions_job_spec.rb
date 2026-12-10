require 'rails_helper'

RSpec.describe BulkActionsJob do
  subject(:job) { described_class.perform_later(account: account, params: params, user: agent) }

  let(:account) { create(:account) }
  let!(:agent) { create(:user, account: account, role: :agent) }
  let!(:conversation_1) { create(:conversation, account_id: account.id, status: :open) }
  let!(:conversation_2) { create(:conversation, account_id: account.id, status: :open) }
  let!(:conversation_3) { create(:conversation, account_id: account.id, status: :open) }
  let(:conversation_ids) { [conversation_1.display_id, conversation_2.display_id, conversation_3.display_id] }
  let(:params) { { type: 'Conversation', fields: { status: 'snoozed' }, ids: conversation_ids } }

  before do
    [conversation_1, conversation_2, conversation_3].each do |conversation|
      create(:inbox_member, inbox: conversation.inbox, user: agent)
    end
  end

  it 'enqueues the job' do
    expect { job }.to have_enqueued_job(described_class)
      .with(account: account, params: params, user: agent)
      .on_queue('medium')
  end

  context 'when job is triggered' do
    let(:bulk_action_job) { double }

    before do
      allow(bulk_action_job).to receive(:perform)
    end

    it 'bulk updates the status' do
      params = {
        type: 'Conversation',
        fields: { status: 'snoozed', assignee_id: agent.id },
        ids: conversation_ids
      }

      expect(conversation_1.status).to eq('open')

      described_class.perform_now(account: account, params: params, user: agent)

      expect(conversation_1.reload.status).to eq('snoozed')
      expect(conversation_2.reload.status).to eq('snoozed')
      expect(conversation_3.reload.status).to eq('snoozed')
    end

    it 'adds labels without changing assignment or status on a group' do
      conversation_1.contact.update!(identifier: '120363000000000001@g.us')
      params = {
        type: 'Conversation',
        fields: { status: 'snoozed', assignee_id: agent.id },
        ids: conversation_ids,
        labels: { add: ['reviewed'] }
      }

      described_class.perform_now(account: account, params: params, user: agent)

      expect(conversation_1.reload).to have_attributes(status: 'open', assignee_id: nil, label_list: ['reviewed'])
      expect(conversation_2.reload).to have_attributes(status: 'snoozed', assignee_id: agent.id, label_list: ['reviewed'])
    end

    it 'refuses resolve and reopen on a group even in a bulk update' do
      conversation_1.contact.update!(identifier: '120363000000000003@g.us')
      conversation_1.update!(status: :resolved)

      described_class.perform_now(
        account: account,
        params: { type: 'Conversation', fields: { status: 'open' }, ids: [conversation_1.display_id] },
        user: agent
      )
      expect(conversation_1.reload.status).to eq('resolved')

      described_class.perform_now(
        account: account,
        params: { type: 'Conversation', fields: { status: 'resolved' }, ids: [conversation_1.display_id] },
        user: agent
      )
      expect(conversation_1.reload.status).to eq('resolved')
    end

    it 'refuses a status change when the group JID is only on the contact inbox' do
      conversation_1.contact.update!(identifier: nil)
      conversation_1.contact_inbox.update!(source_id: '120363000000000004@g.us')

      described_class.perform_now(
        account: account,
        params: { type: 'Conversation', fields: { status: 'resolved' }, ids: [conversation_1.display_id] },
        user: agent
      )

      expect(conversation_1.reload.status).to eq('open')
    end

    it 'skips conversations without a ticket when the account requires one' do
      account.enable_features!(:ticket_required_to_resolve)
      conversation_2.update!(movidesk_ticket_number: 'MD-200')

      described_class.perform_now(
        account: account,
        params: { type: 'Conversation', fields: { status: 'resolved' }, ids: conversation_ids },
        user: agent
      )

      expect(conversation_1.reload.status).to eq('open')
      expect(conversation_2.reload.status).to eq('resolved')
      expect(conversation_3.reload.status).to eq('open')
    end

    it 'keeps snoozing available without a ticket when the account requires one' do
      account.enable_features!(:ticket_required_to_resolve)

      described_class.perform_now(account: account, params: params, user: agent)

      expect(conversation_1.reload.status).to eq('snoozed')
      expect(conversation_2.reload.status).to eq('snoozed')
      expect(conversation_3.reload.status).to eq('snoozed')
    end

    it 'bulk updates the assignee_id' do
      params = {
        type: 'Conversation',
        fields: { status: 'snoozed', assignee_id: agent.id },
        ids: conversation_ids
      }

      expect(conversation_1.assignee_id).to be_nil

      described_class.perform_now(account: account, params: params, user: agent)

      expect(conversation_1.reload.assignee_id).to eq(agent.id)
      expect(conversation_2.reload.assignee_id).to eq(agent.id)
      expect(conversation_3.reload.assignee_id).to eq(agent.id)
    end

    it 'bulk updates the snoozed_until' do
      params = {
        type: 'Conversation',
        fields: { status: 'snoozed', snoozed_until: Time.zone.now },
        ids: conversation_ids
      }

      expect(conversation_1.snoozed_until).to be_nil

      described_class.perform_now(account: account, params: params, user: agent)

      expect(conversation_1.reload.snoozed_until).to be_present
      expect(conversation_2.reload.snoozed_until).to be_present
      expect(conversation_3.reload.snoozed_until).to be_present
    end

    it 'skips conversations whose inbox the agent does not belong to' do
      forbidden_conversation = create(:conversation, account_id: account.id, status: :open)
      params = {
        type: 'Conversation',
        fields: { status: 'resolved' },
        ids: [conversation_1.display_id, forbidden_conversation.display_id]
      }

      described_class.perform_now(account: account, params: params, user: agent)

      expect(conversation_1.reload.status).to eq('resolved')
      expect(forbidden_conversation.reload.status).to eq('open')
    end
  end
end
