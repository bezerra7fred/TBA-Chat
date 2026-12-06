# frozen_string_literal: true

require 'pathname'

module ChatwootApp
  def self.root
    Pathname.new(File.expand_path('..', __dir__))
  end

  def self.max_limit
    100_000
  end

  # TBA Chat ships without the upstream paid edition. The checks below were
  # only true on Chatwoot Cloud or with a paid self-hosted license, so they
  # stay false and keep the code that calls them on the community path.
  def self.chatwoot_cloud?
    false
  end

  def self.self_hosted_paid?
    false
  end

  def self.advanced_search_allowed?
    false
  end

  def self.help_center_root
    ENV.fetch('HELPCENTER_URL', nil) || ENV.fetch('FRONTEND_URL', nil)
  end

  def self.otel_enabled?
    otel_provider = InstallationConfig.find_by(name: 'OTEL_PROVIDER')&.value
    secret_key = InstallationConfig.find_by(name: 'LANGFUSE_SECRET_KEY')&.value

    otel_provider.present? && secret_key.present? && otel_provider == 'langfuse'
  end
end
