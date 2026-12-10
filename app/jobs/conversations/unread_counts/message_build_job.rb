class Conversations::UnreadCounts::MessageBuildJob < ApplicationJob
  queue_as :low

  # A refresh build rewrites the snapshot after activation, covering the messages that
  # arrived while the flag was off and the snapshot was frozen. If another build holds
  # the lock, retry instead of dropping the refresh: 12 attempts at 1 minute each outlast
  # the 10-minute lock TTL, so the refresh keeps waiting until the running build is done.
  MAX_REFRESH_ATTEMPTS = 12
  REFRESH_RETRY_DELAY = 1.minute

  def perform(account_id, refresh: false)
    account = Account.find_by(id: account_id)
    return if account.blank?
    return unless account.feature_enabled?(Conversations::UnreadCounts::Counter::MESSAGE_FEATURE_FLAG)
    return if !refresh && Conversations::UnreadCounts::MessageCountStore.ready?(account.id)

    build!(account, refresh: refresh)
  end

  private

  def build!(account, refresh:)
    token = Conversations::UnreadCounts::MessageBuilder.new(account).build!
    return if token.present? || !refresh
    return if executions >= MAX_REFRESH_ATTEMPTS

    retry_job(wait: REFRESH_RETRY_DELAY)
  end
end
