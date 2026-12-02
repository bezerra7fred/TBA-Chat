class Realtime::MessagePushJob < ApplicationJob
  queue_as :default

  def perform(message_id)
    message = Message.find_by(id: message_id)
    return if message.blank?

    Realtime::MessagePushService.new(message: message).perform
  end
end
