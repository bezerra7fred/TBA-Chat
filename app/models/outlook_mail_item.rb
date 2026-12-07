# Listing cache of one Outlook message. The body is never stored here; the
# reader fetches it live from Graph. Personal fields are encrypted at rest.
class OutlookMailItem < ApplicationRecord
  belongs_to :user

  encrypts :subject
  encrypts :from_name
  encrypts :from_address
  encrypts :preview

  validates :graph_id, presence: true, uniqueness: { scope: :user_id }
  validates :folder, presence: true, inclusion: { in: OutlookMail::Folders::KEYS }

  scope :newest_first, -> { order(received_at: :desc, id: :desc) }

  def as_list_json
    {
      id: graph_id,
      folder: folder,
      subject: subject,
      from: { name: from_name, address: from_address },
      received_at: received_at,
      is_read: is_read,
      has_attachments: has_attachments,
      preview: preview
    }
  end
end
