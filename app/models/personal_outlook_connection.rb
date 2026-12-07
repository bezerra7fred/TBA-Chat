# Personal Outlook mailbox of one user, reached through Microsoft Graph with
# delegated OAuth tokens. Tokens are always encrypted at rest (no fallback to
# plain text: without Active Record Encryption keys the connection cannot be saved).
class PersonalOutlookConnection < ApplicationRecord
  SYNC_INTERVAL = 60.seconds

  belongs_to :user

  encrypts :access_token
  encrypts :refresh_token

  enum :status, { connected: 0, expired: 1, error: 2 }

  validates :email, :refresh_token, presence: true
  validates :user_id, uniqueness: true

  # Connections in error keep syncing (behind the job back-off); expired ones wait for a reconnect.
  scope :syncable, -> { where(status: %i[connected error]) }
  scope :due_for_sync, -> { syncable.where(last_sync_at: nil).or(syncable.where(last_sync_at: ...SYNC_INTERVAL.ago)) }

  def access_token_fresh?
    access_token.present? && access_token_expires_at.present? && access_token_expires_at > 2.minutes.from_now
  end

  def mark_error!(code)
    update!(status: :error, last_error_code: code.to_s.first(64), last_error_at: Time.current)
  end

  def mark_expired!(code = 'invalid_grant')
    update!(status: :expired, access_token: nil, access_token_expires_at: nil,
            last_error_code: code.to_s.first(64), last_error_at: Time.current)
  end

  def as_status_json
    {
      connected: true,
      status: status,
      email: email,
      last_sync_at: last_sync_at,
      last_error_code: last_error_code
    }
  end
end
