# Builds the payload a hidden tab receives through Web Push.
#
# The service worker forwards the same payload to every open page with
# postMessage, so the dashboard can update without ActionCable. When the full
# message does not fit in a push (WebPush limits the payload to 4 KB), the
# payload asks the page to fetch the conversation instead of showing a
# truncated bubble.
class Realtime::MessagePushPayload
  include Rails.application.routes.url_helpers

  MAX_PAYLOAD_BYTES = 3072
  PREVIEW_LENGTH = 140
  DEFAULT_TITLE = 'TBA Chat'.freeze

  pattr_initialize [:message!]

  def payload
    @payload ||= build_payload
  end

  private

  delegate :conversation, :account, to: :message

  def build_payload
    full_payload = base_payload.merge(data: data_payload.merge(message: message.push_event_data))
    return full_payload if JSON.generate(full_payload).bytesize <= MAX_PAYLOAD_BYTES

    base_payload.merge(data: data_payload.merge(message: nil, needs_fetch: true))
  end

  def base_payload
    {
      type: 'message_sync',
      title: title,
      body: body,
      tag: "tba-message-#{message.id}",
      url: conversation_url,
      conversation_id: conversation.display_id,
      message_id: message.id
    }
  end

  def data_payload
    {
      account_id: account.id,
      conversation_id: conversation.display_id,
      message_id: message.id,
      last_activity_at: conversation.last_activity_at.to_i
    }
  end

  def title
    sender = message.sender
    sender.try(:available_name).presence || sender.try(:name).presence || DEFAULT_TITLE
  end

  def body
    content = message.content.to_s.squish
    return content.truncate(PREVIEW_LENGTH) if content.present?
    return 'Anexo' if message.attachments.present?

    'Nova mensagem'
  end

  def conversation_url
    app_account_conversation_url(account_id: account.id, id: conversation.display_id)
  end
end
