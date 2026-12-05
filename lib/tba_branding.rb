# Applies the TBA Chat identity from config/tba_branding.yml.
#
# Two independent paths revert the identity today:
#   1. InstallationConfig rows created with the Chatwoot defaults are never
#      rewritten, because ConfigLoader runs with reconcile_only_new: true.
#   2. The tab title, the manifest and the favicons live in upstream files that
#      a sync can overwrite.
#
# This class is the single source of truth. enforce! is idempotent and runs
# after ConfigLoader on web boot, seed and db:migrate.
class TbaBranding
  CONFIG_PATH = Rails.root.join('config/tba_branding.yml')
  ASSET_CONFIG_KEYS = %w[LOGO LOGO_DARK LOGO_THUMBNAIL].freeze
  MANIFEST_ICON_SIZES = %w[192x192 512x512].freeze

  class << self
    def config
      @config ||= YAML.safe_load(File.read(CONFIG_PATH)).with_indifferent_access.freeze
    end

    def installation_configs
      config.fetch('installation_configs', {}).with_indifferent_access
    end

    def favicons
      config.fetch('favicons', [])
    end

    def cleared_defaults
      config.fetch('cleared_defaults', {}).with_indifferent_access
    end

    # Returns the names of the installation configs written, or [] when
    # everything was already correct. Asset problems are logged, never raised,
    # so a missing file cannot stop the web process from booting.
    def enforce!
      return [] unless database_ready?

      changed = enforce_installation_configs! + clear_upstream_defaults!
      verify_assets!
      GlobalConfig.clear_cache if changed.any?
      changed
    rescue StandardError => e
      Rails.logger.error("[TbaBranding] Enforcement failed: #{e.class}: #{e.message}")
      []
    end

    def asset_version
      @asset_version ||= begin
        digest = Digest::SHA256.new
        referenced_assets.each { |path| digest.file(public_path(path)) if asset_available?(path) }
        [config['asset_version'], digest.hexdigest.first(8)].compact_blank.join('-')
      end
    end

    def versioned_asset_path(path)
      "#{path}?v=#{asset_version}"
    end

    def manifest
      name = installation_configs.fetch('INSTALLATION_NAME', 'TBAChat')
      manifest_config = config.fetch('manifest', {}).with_indifferent_access

      {
        name: name,
        short_name: name,
        icons: manifest_icons,
        start_url: manifest_config.fetch('start_url', '/'),
        display: manifest_config.fetch('display', 'standalone'),
        background_color: manifest_config['background_color'],
        theme_color: manifest_config['theme_color']
      }.compact
    end

    def asset_available?(path)
      File.file?(public_path(path))
    end

    private

    def database_ready?
      return false unless defined?(ActiveRecord::Base)

      ActiveRecord::Base.connection.data_source_exists?('installation_configs')
    rescue StandardError => e
      Rails.logger.warn("[TbaBranding] Skipping enforcement: installation_configs is not available (#{e.class}: #{e.message})")
      false
    end

    def enforce_installation_configs!
      installation_configs.each_with_object([]) do |(name, value), changed|
        next if ASSET_CONFIG_KEYS.include?(name) && !asset_available?(value)

        record = InstallationConfig.find_or_initialize_by(name: name)
        record.locked = true
        next if record.persisted? && record.value == value && record.locked?

        record.value = value
        record.save!
        changed << name
      end
    end

    def clear_upstream_defaults!
      cleared_defaults.each_with_object([]) do |(name, upstream_value), changed|
        record = InstallationConfig.find_by(name: name)
        next unless record && record.value == upstream_value

        record.value = ''
        record.locked = false
        record.save!
        changed << name
      end
    end

    def verify_assets!
      (ASSET_CONFIG_KEYS.map { |key| installation_configs[key] } + favicons.map { |f| f['href'] }).compact.uniq.each do |path|
        next if asset_available?(path)

        Rails.logger.error("[TbaBranding] Missing brand asset #{path}: keeping the current value and the screen unchanged")
      end
    end

    def manifest_icons
      entries = config['manifest_icons']
      entries = derived_manifest_icons if entries.blank?

      entries.filter_map do |icon|
        href = icon['href']
        next unless asset_available?(href)

        {
          src: versioned_asset_path(href),
          sizes: icon['sizes'],
          type: icon['type'] || 'image/png',
          purpose: icon['purpose'] || 'any'
        }.compact
      end
    end

    # Fallback for a branding file without an explicit manifest_icons list.
    def derived_manifest_icons
      favicons.select { |favicon| favicon['rel'] == 'icon' && MANIFEST_ICON_SIZES.include?(favicon['sizes']) }
    end

    def referenced_assets
      (installation_configs.values_at(*ASSET_CONFIG_KEYS) + favicons.flat_map { |favicon| favicon['href'] }).compact.uniq
    end

    def public_path(path)
      Rails.public_path.join(path.to_s.delete_prefix('/'))
    end
  end
end
