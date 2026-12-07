# A personal reminder of one user: a message for a date and time. When
# remind_enabled is on and the time comes, the dashboard shows it in a popup
# until the user resolves it. remind_at is stored in UTC; the client shows it
# in the user's time zone.
class Reminder < ApplicationRecord
  MAX_MESSAGE_LENGTH = 500
  MAX_PER_USER = 1000

  belongs_to :user

  enum :status, { pending: 0, done: 1 }, validate: true

  before_validation :normalize_message

  validates :message, presence: true, length: { maximum: MAX_MESSAGE_LENGTH }
  validates :remind_at, presence: true
  validates :remind_enabled, inclusion: { in: [true, false] }
  validate :user_reminder_limit, on: :create

  scope :chronological, -> { order(:remind_at, :id) }

  def complete!
    update!(status: :done)
  end

  def reopen!
    update!(status: :pending)
  end

  private

  # The message is plain text and is kept exactly as typed: "ligar <cliente>"
  # must not lose a word. It is never rendered as HTML (JSON, Vue text
  # interpolation and the system notification body), so angle brackets are
  # harmless. Removing or entity-encoding them would change what the user
  # wrote; only the surrounding blank space is trimmed.
  def normalize_message
    self.message = message.strip if message.is_a?(String)
  end

  def user_reminder_limit
    return if user.blank?
    return if user.reminders.count < MAX_PER_USER

    errors.add(:base, I18n.t('reminders.limit_reached'))
  end
end
