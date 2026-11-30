# Re-apply the TBA Chat identity after ConfigLoader and after any upstream
# config file was replaced. Runs once per web process boot; TbaBranding.enforce!
# is idempotent and leaves unrelated installation configs untouched.
Rails.application.config.after_initialize do
  # Specs call TbaBranding.enforce! explicitly; booting the test app must not
  # commit rows outside the transactional fixtures.
  next if Rails.env.test?
  next if ENV['SKIP_TBA_BRANDING_ENFORCER'] == 'true'

  changed = TbaBranding.enforce!
  Rails.logger.info("[TbaBranding] Enforced on boot: #{changed.join(', ')}") if changed.present?
end
