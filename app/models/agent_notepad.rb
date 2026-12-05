# A private scratchpad that belongs to one agent inside one account. It is not
# attached to a conversation or contact and is never serialized into messages.
class AgentNotepad < ApplicationRecord
  MAX_CONTENT_LENGTH = 100_000

  belongs_to :account
  belongs_to :user

  validates :content, length: { maximum: MAX_CONTENT_LENGTH }
  validates :user_id, uniqueness: { scope: :account_id }
end
