require 'rails_helper'

describe Realtime::MessagePushService do
  let!(:account) { create(:account) }
  let!(:agent) { create(:user, account: account) }
  let!(:inbox) { create(:inbox, account: account) }
  let!(:conversation) { create(:conversation, account: account, inbox: inbox, assignee: agent) }
  let!(:message) do
    create(:message, account: account, inbox: inbox, conversation: conversation,
                     message_type: 'incoming', content: 'Olá, tudo bem?')
  end
  let(:sent_pushes) { [] }

  before do
    create(:inbox_member, user: agent, inbox: inbox)
    create(:notification_subscription, :browser_push, user: agent,
                                                      identifier: "endpoint-#{agent.id}",
                                                      subscription_attributes: {
                                                        endpoint: 'https://push.example.com/agent',
                                                        p256dh: 'p256dh-key',
                                                        auth: 'auth-key'
                                                      })
    allow(VapidService).to receive(:configured?).and_return(true)
    allow(VapidService).to receive(:public_key).and_return('public-key')
    allow(VapidService).to receive(:private_key).and_return('private-key')
    allow(WebPush).to receive(:payload_send) { |**args| sent_pushes << args }
    enable_new_message_push(agent)
  end

  def enable_new_message_push(user, flags: [:push_assigned_conversation_new_message])
    setting = user.notification_settings.find_by(account_id: account.id)
    setting.selected_push_flags = flags
    setting.save!
  end

  def sent_payload
    JSON.parse(sent_pushes.last[:message])
  end

  describe '#perform' do
    it 'pushes every incoming message to the subscribed agent with sync data' do
      described_class.new(message: message).perform

      expect(WebPush).to have_received(:payload_send).with(
        hash_including(
          endpoint: 'https://push.example.com/agent',
          p256dh: 'p256dh-key',
          auth: 'auth-key',
          ttl: described_class::PUSH_TTL_SECONDS,
          urgency: 'high'
        )
      )

      payload = sent_payload
      expect(payload['type']).to eq('message_sync')
      expect(payload['conversation_id']).to eq(conversation.display_id)
      expect(payload['message_id']).to eq(message.id)
      expect(payload['data']['message']['content']).to eq('Olá, tudo bem?')
      expect(payload['tag']).to eq("tba-message-#{message.id}")
    end

    it 'sends the conversation URL and the last activity in the payload' do
      described_class.new(message: message).perform

      payload = sent_payload
      expect(payload['url']).to include("/conversations/#{conversation.display_id}")
      expect(payload['data']['conversation_id']).to eq(conversation.display_id)
      expect(payload['data']['last_activity_at']).to eq(conversation.last_activity_at.to_i)
    end

    it 'skips outgoing messages' do
      outgoing = create(:message, account: account, inbox: inbox, conversation: conversation,
                                  message_type: 'outgoing', sender: agent, content: 'resposta')

      described_class.new(message: outgoing).perform

      expect(WebPush).not_to have_received(:payload_send)
    end

    it 'does not push when the agent disabled new message push' do
      enable_new_message_push(agent, flags: [])

      described_class.new(message: message).perform

      expect(WebPush).not_to have_received(:payload_send)
    end

    it 'does not push twice when the in-app notification already carries the sync' do
      create(:notification, account: account, user: agent, primary_actor: conversation,
                            secondary_actor: message,
                            notification_type: 'assigned_conversation_new_message')

      described_class.new(message: message).perform

      expect(WebPush).not_to have_received(:payload_send)
    end

    it 'does not push to an agent without access to the conversation' do
      other_agent = create(:user, account: account)
      enable_new_message_push(other_agent)
      create(:notification_subscription, :browser_push, user: other_agent,
                                                        identifier: "endpoint-#{other_agent.id}",
                                                        subscription_attributes: {
                                                          endpoint: 'https://push.example.com/other',
                                                          p256dh: 'p256dh-key',
                                                          auth: 'auth-key'
                                                        })
      inbox.inbox_members.where(user: other_agent).destroy_all

      described_class.new(message: message).perform

      expect(WebPush).to have_received(:payload_send).once
      expect(WebPush).to have_received(:payload_send).with(
        hash_including(endpoint: 'https://push.example.com/agent')
      )
    end

    it 'stays inert without VAPID, without errors, even with a subscription' do
      allow(VapidService).to receive(:configured?).and_return(false)

      expect { described_class.new(message: message).perform }.not_to raise_error
      expect(WebPush).not_to have_received(:payload_send)
    end

    it 'removes an expired subscription' do
      response = instance_double(Net::HTTPResponse, body: 'Subscription is invalid')
      allow(WebPush).to receive(:payload_send)
        .and_raise(WebPush::InvalidSubscription.new(response, 'fcm.googleapis.com'))

      expect { described_class.new(message: message).perform }
        .to change(NotificationSubscription, :count).by(-1)
    end
  end
end
