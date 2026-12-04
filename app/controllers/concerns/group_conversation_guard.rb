module GroupConversationGuard
  extend ActiveSupport::Concern

  private

  # Group conversations do not belong to an agent and cannot change lifecycle.
  # The API refuses the action instead of silently ignoring it.
  def reject_group_conversation(action)
    render json: {
      error: 'group_conversations_cannot_be_changed',
      action: action,
      message: 'This conversation is a group. Group conversations cannot be assigned or change status.'
    }, status: :unprocessable_entity
  end
end
