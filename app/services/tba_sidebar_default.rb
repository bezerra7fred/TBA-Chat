# One-time default for the conversation sidebar width.
#
# The sidebar starts collapsed (icon-only) for every account. A user who never
# received the migration marker gets 56px once and the marker is stored next to
# sidebar_width; after that the saved width is respected, including a width the
# user picked by expanding or dragging.
class TbaSidebarDefault
  KEY = 'sidebar_default_collapsed_v1'.freeze
  WIDTH = 56

  # Returns the width the shell should render, or nil when there is no
  # authenticated user (public shell), so the HTML never overrides a saved
  # width with the anonymous default.
  def self.apply(user)
    return nil unless user

    settings = user.ui_settings.presence || {}
    return saved_width(settings) if settings[KEY]

    user.update_columns(
      ui_settings: settings.merge('sidebar_width' => WIDTH, KEY => true)
    )
    WIDTH
  rescue ActiveRecord::ActiveRecordError => e
    Rails.logger.warn("[TbaSidebar] Could not apply the collapsed default: #{e.class}: #{e.message}")
    saved_width(settings)
  end

  def self.saved_width(settings)
    settings['sidebar_width'].presence || WIDTH
  end
  private_class_method :saved_width
end
