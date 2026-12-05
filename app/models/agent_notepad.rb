# A private scratchpad that belongs to one agent inside one account. It is not
# attached to a conversation or contact and is never serialized into messages.
class AgentNotepad < ApplicationRecord
  MAX_CONTENT_LENGTH = 100_000

  belongs_to :account
  belongs_to :user

  validates :content, length: { maximum: MAX_CONTENT_LENGTH }
  validates :user_id, uniqueness: { scope: :account_id }

  # Two tabs opening the notepad at the same time can both miss the existing
  # row and race on the unique index. The loser reads the row the winner wrote
  # instead of returning an error to the agent.
  def self.for(account:, user:)
    find_or_create_by!(account: account, user: user)
  rescue ActiveRecord::RecordNotUnique
    find_by!(account: account, user: user)
  end
end
