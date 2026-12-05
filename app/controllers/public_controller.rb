# TODO: we should switch to ActionController::API for the base classes
# One of the specs is failing when I tried doing that, lets revisit in future
class PublicController < ActionController::Base
  include RequestExceptionHandler
  skip_before_action :verify_authenticity_token

  private

  def ensure_custom_domain_request
    domain = request.host
    return if DomainHelper.chatwoot_domain?(domain)

    @portal = ::Portal.find_by(custom_domain: domain)
    return if @portal.present?

    render json: { error: unregistered_domain_message(domain) }, status: :unauthorized and return
  end

  # MAILER_SUPPORT_EMAIL is the installation's own support address; without
  # it the error only names the domain.
  def unregistered_domain_message(domain)
    message = "Domain: #{domain} is not registered with us."
    support_email = GlobalConfigService.load('MAILER_SUPPORT_EMAIL', nil)
    return message if support_email.blank?

    "#{message} Please send us an email at #{support_email} with the custom domain name and account API key"
  end

  def ensure_portal_feature_enabled
    return unless ChatwootApp.chatwoot_cloud?
    return if @portal.account.feature_enabled?('help_center')

    render 'public/api/v1/portals/not_active', status: :payment_required
  end
end
