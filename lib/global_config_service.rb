class GlobalConfigService
  def self.load(config_key, default_value)
    config = GlobalConfig.get(config_key)[config_key]
    return config if config.present? || config == false

    # To support migrating existing instance relying on env variables
    # TODO: deprecate this later down the line
    config_value = ENV.fetch(config_key) { default_value }

    return if config_value.blank?

    i = InstallationConfig.where(name: config_key).first_or_create(value: config_value, locked: false)
    # Clear the cached blank even when another request created the configured value.
    GlobalConfig.clear_cache if i.value.present? || i.value == false
    i.value
  end

  def self.account_signup_enabled?
    ENV.fetch('ENABLE_ACCOUNT_SIGNUP', 'false').in?(%w[true api_only]) || InstallationConfig.find_by(name: 'ACCOUNT_SIGNUP_ENABLED')&.value == true
  rescue StandardError
    false
  end

  # Explicit opt-in for an existing user to add a workspace from the
  # dashboard. Read from ENV and the installation config without the Redis
  # cache so tests and config changes take effect immediately.
  def self.dashboard_account_creation_enabled?
    values = [
      ENV.fetch('CREATE_NEW_ACCOUNT_FROM_DASHBOARD', nil),
      InstallationConfig.find_by(name: 'CREATE_NEW_ACCOUNT_FROM_DASHBOARD')&.value
    ]
    values.any? { |value| ActiveRecord::Type::Boolean.new.cast(value) == true }
  rescue StandardError
    false
  end
end
