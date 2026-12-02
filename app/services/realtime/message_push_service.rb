# Sends one browser push per new incoming message to the agents who follow the
# conversation. The service worker wakes up, shows the native notification and
# forwards the message to every open page, so the conversation stays in sync
# even when the browser froze or discarded the tab and ActionCable is gone.
class Realtime::MessagePushService
  PUSH_TTL_SECONDS = 3600

  pattr_initialize [:message!]

  def perform
    return if VapidService.public_key.blank?
    return unless message.incoming?
    return if message.private?
    return if conversation.contact&.blocked?

    subscriptions.each { |subscription| deliver(subscription) }
  end

  private

  delegate :account, :conversation, to: :message

  def subscriptions
    @subscriptions ||= NotificationSubscription.browser_push.where(user_id: recipient_ids)
  end

  def recipient_ids
    @recipient_ids ||= candidate_users.select { |user| wants_push?(user) && !already_notified?(user) }.map(&:id)
  end

  def candidate_users
    users = [conversation.assignee] + conversation.conversation_participants.includes(:user).map(&:user) +
            conversation.inbox.members.to_a
    users.compact.uniq.reject { |user| sender_is_user?(user) }.select { |user| user_can_access?(user) }
  end

  def sender_is_user?(user)
    message.sender.is_a?(User) && message.sender_id == user.id
  end

  def user_can_access?(user)
    account_user = AccountUser.find_by(account_id: account.id, user_id: user.id)
    return false if account_user.blank?

    ConversationPolicy.new({ user: user, account: account, account_user: account_user }, conversation).show?
  end

  def wants_push?(user)
    setting = NotificationSetting.find_by(account_id: account.id, user_id: user.id)
    return false if setting.blank?

    setting.push_assigned_conversation_new_message? || setting.push_participating_conversation_new_message?
  end

  # The in-app notification already sends a push carrying the same sync data;
  # sending a second one would show two notifications for one message.
  def already_notified?(user)
    conversation.notifications.exists?(user_id: user.id, secondary_actor: message)
  end

  def deliver(subscription)
    WebPush.payload_send(
      message: payload_json,
      endpoint: subscription.subscription_attributes['endpoint'],
      p256dh: subscription.subscription_attributes['p256dh'],
      auth: subscription.subscription_attributes['auth'],
      vapid: vapid_options,
      ttl: PUSH_TTL_SECONDS,
      urgency: 'high',
      ssl_timeout: 5,
      open_timeout: 5,
      read_timeout: 5
    )
    Rails.logger.info("Message push sent to user #{subscription.user_id} for message #{message.id}")
  rescue StandardError => e
    handle_push_error(e, subscription)
  end

  def vapid_options
    {
      subject: Realtime::MessagePushPayload.new(message: message).payload[:url],
      public_key: VapidService.public_key,
      private_key: VapidService.private_key
    }
  end

  def payload_json
    @payload_json ||= Realtime::MessagePushPayload.new(message: message).payload.to_json
  end

  def handle_push_error(error, subscription)
    case error
    when WebPush::ExpiredSubscription, WebPush::InvalidSubscription, WebPush::Unauthorized
      Rails.logger.info "WebPush subscription expired: #{error.message}"
      subscription.destroy!
    when WebPush::TooManyRequests
      Rails.logger.warn "WebPush rate limited for user #{subscription.user_id}: #{error.message}"
    when Errno::ECONNRESET, Net::OpenTimeout, Net::ReadTimeout, Socket::ResolutionError
      Rails.logger.error "WebPush operation error: #{error.message}"
    else
      ChatwootExceptionTracker.new(error, account: account).capture_exception
    end
  end
end
