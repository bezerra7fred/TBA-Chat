# configuration related audited gem : https://github.com/collectiveidea/audited

# Enterprise::AuditLog only exists when the enterprise overlay is part of the
# build. Without it Audited keeps its own default class, and no core model
# enables auditing on its own.
Audited.config do |config|
  config.audit_class = 'Enterprise::AuditLog' if Rails.configuration.x[:enterprise_enabled]
end
