# Mail folders exposed by the e-mail module, by their Graph well-known names.
module OutlookMail::Folders
  KEYS = %w[inbox sentitems drafts deleteditems].freeze
  # Folders whose list shows the recipient instead of the sender.
  OUTGOING = %w[sentitems drafts].freeze
  BADGE = 'inbox'.freeze

  def self.valid!(folder)
    folder = folder.to_s.presence || 'inbox'
    raise ActionController::BadRequest, 'invalid folder' unless KEYS.include?(folder)

    folder
  end
end
