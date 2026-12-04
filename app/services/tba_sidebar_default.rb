# One-time default for the conversation sidebar width.
#
# The sidebar starts collapsed (icon-only) for every account. A user who never
# received the migration marker gets 56px once and the marker is stored next to
# sidebar_width; after that the saved width is respected, including a width the
# user picked by expanding or dragging.
class TbaSidebarDefault
  KEY = 'sidebar_default_collapsed_v1'.freeze
  WIDTH = 56
  LEGACY_DEFAULT_WIDTH = 200

  # Returns the width the shell should render, or nil when there is no
  # authenticated user (public shell), so the HTML never overrides a saved
  # width with the anonymous default.
  def self.apply(user)
    return nil unless user

    settings = user.ui_settings.presence || {}
    return saved_width(settings) if settings[KEY]

    # A width changed after the legacy default (for example by dragging before
    # the profile reply arrived) must not be reset by a late migration.
    width = migrated_width(settings)
    user.update_columns(
      ui_settings: settings.merge('sidebar_width' => width, KEY => true)
    )
    width
  rescue ActiveRecord::ActiveRecordError => e
    Rails.logger.warn("[TbaSidebar] Could not apply the collapsed default: #{e.class}: #{e.message}")
    saved_width(settings)
  end

  def self.migrated_width(settings)
    current = settings['sidebar_width']
    return WIDTH if current.nil? || current.to_i == LEGACY_DEFAULT_WIDTH

    current
  end
  private_class_method :migrated_width

  def self.saved_width(settings)
    settings['sidebar_width'].presence || WIDTH
  end
  private_class_method :saved_width
end
