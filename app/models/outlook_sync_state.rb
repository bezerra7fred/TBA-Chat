# Delta cursor and unread counter of one Outlook folder of one user.
class OutlookSyncState < ApplicationRecord
  belongs_to :user

  validates :folder, presence: true, inclusion: { in: OutlookMail::Folders::KEYS }
  validates :folder, uniqueness: { scope: :user_id }
end
