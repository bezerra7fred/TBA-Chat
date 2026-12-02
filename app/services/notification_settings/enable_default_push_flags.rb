# Enables the default push flags on every existing notification setting without
# touching the others. Idempotent: a second run changes nothing.
class NotificationSettings::EnableDefaultPushFlags
  DEFAULT_PUSH_FLAGS = %i[
    push_conversation_creation
    push_conversation_assignment
    push_assigned_conversation_new_message
    push_participating_conversation_new_message
  ].freeze

  def perform
    changes = []
    NotificationSetting.find_each do |setting|
      previous = setting.push_flags
      setting.selected_push_flags = (setting.selected_push_flags + DEFAULT_PUSH_FLAGS).uniq
      next if setting.push_flags == previous

      setting.save!(validate: false)
      changes << {
        id: setting.id,
        user_id: setting.user_id,
        account_id: setting.account_id,
        previous_flags: previous,
        current_flags: setting.push_flags
      }
    end
    changes
  end
end
