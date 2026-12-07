# Global floating notebook of a signed-in user. It is independent from
# accounts, conversations and contact notes, and holds the user's notes: the
# open ones are the tabs, the closed ones stay archived until deleted.
class Notebook < ApplicationRecord
  MAX_TABS = 20
  MAX_NOTES = 200
  # BCrypt reads at most 72 bytes.
  PASSWORD_LENGTH = (4..72)
  UNLOCK_TTL = 1.hour
  UNLOCK_PURPOSE = :notebook_unlock

  belongs_to :user
  belongs_to :active_tab, class_name: 'NotebookTab', optional: true
  has_many :notes, class_name: 'NotebookTab', dependent: :destroy, inverse_of: :notebook
  # Filtered views of the notes; :notes owns their removal.
  has_many :tabs, -> { where(closed_at: nil).order(:position, :id) },
           class_name: 'NotebookTab', dependent: nil, inverse_of: :notebook
  has_many :archived_tabs, -> { where.not(closed_at: nil).order(updated_at: :desc, id: :desc) },
           class_name: 'NotebookTab', dependent: nil, inverse_of: :notebook

  validates :user_id, uniqueness: true
  validate :active_tab_belongs_to_the_notebook

  # Two tabs opening the notebook at the same time can both miss the existing
  # row and race on the unique index. The loser reads the row the winner wrote
  # instead of returning an error.
  def self.for(user)
    find_or_create_by!(user: user)
  rescue ActiveRecord::RecordNotUnique
    find_by!(user: user)
  end

  def self.unlock_verifier
    Rails.application.message_verifier(UNLOCK_PURPOSE)
  end

  # Screen lock only: the password hides the notebook from the dashboard, the
  # notes are not encrypted.
  def locked?
    lock_digest.present?
  end

  def password_matches?(password)
    return false unless locked? && password.is_a?(String)

    BCrypt::Password.new(lock_digest).is_password?(password)
  rescue BCrypt::Errors::InvalidHash
    false
  end

  def change_password!(password)
    unless password.is_a?(String) && PASSWORD_LENGTH.cover?(password.bytesize)
      errors.add(:base, I18n.t('notebooks.password_length', min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max))
      raise ActiveRecord::RecordInvalid, self
    end

    update!(lock_digest: BCrypt::Password.create(password, cost: bcrypt_cost))
  end

  def remove_password!
    update!(lock_digest: nil)
  end

  # Short-lived proof that this session typed the password. It names the user
  # and the current password, so a new password voids older tokens.
  def unlock_token
    self.class.unlock_verifier.generate([user_id, lock_fingerprint], expires_in: UNLOCK_TTL, purpose: UNLOCK_PURPOSE)
  end

  def unlocked_by?(token)
    return true unless locked?
    return false unless token.is_a?(String) && token.present?

    self.class.unlock_verifier.verified(token, purpose: UNLOCK_PURPOSE) == [user_id, lock_fingerprint]
  rescue ActiveSupport::MessageVerifier::InvalidSignature, ArgumentError
    false
  end

  # Archived notes keep their old position, so only open tabs take a slot.
  def available_position
    taken = tabs.pluck(:position)
    (0...MAX_TABS).find { |position| taken.exclude?(position) }
  end

  # The next open tab after the given position, else the closest one before it.
  def neighbour_tab_id(position)
    tabs.where('position > ?', position).first&.id || tabs.where(position: ...position).last&.id
  end

  private

  def lock_fingerprint
    Digest::SHA256.hexdigest(lock_digest.to_s)[0, 16]
  end

  def bcrypt_cost
    ActiveModel::SecurePassword.min_cost ? BCrypt::Engine::MIN_COST : BCrypt::Engine.cost
  end

  def active_tab_belongs_to_the_notebook
    return if active_tab_id.blank?
    return if tabs.exists?(id: active_tab_id)

    errors.add(:active_tab, :invalid)
  end
end
