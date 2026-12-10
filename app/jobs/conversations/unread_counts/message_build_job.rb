class Conversations::UnreadCounts::MessageBuildJob < ApplicationJob
  queue_as :low

  def perform(account_id)
    account = Account.find_by(id: account_id)
    return if account.blank?
    return unless account.feature_enabled?(Conversations::UnreadCounts::Counter::MESSAGE_FEATURE_FLAG)
    return if Conversations::UnreadCounts::MessageCountStore.ready?(account.id)

    Conversations::UnreadCounts::MessageBuilder.new(account).build!
  end
end
