json.reminders @reminders, partial: 'api/v1/reminders/reminder', as: :reminder
json.max_message_length Reminder::MAX_MESSAGE_LENGTH
