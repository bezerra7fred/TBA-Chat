# Enforces the account rule that a conversation must have a Movidesk ticket
# before a human agent can resolve it.
#
# System writers (automation rules, jobs, bots and imports) are exempt on
# purpose: Current.user is not a User during those flows, or Current.executed_by
# marks an automation rule. A missing ticket must never break them in cascade.
class Conversations::TicketRequirement
  FEATURE_NAME = 'ticket_required_to_resolve'.freeze
  ERROR_CODE = 'ticket_required_to_resolve'.freeze

  class << self
    def enabled?(account)
      account.present? && account.feature_enabled?(FEATURE_NAME)
    end

    def missing?(conversation)
      conversation.present? && conversation.movidesk_ticket_number.blank?
    end

    # A human action is a request or job executed on behalf of a signed-in User.
    # Automation rules set Current.executed_by and jobs/bots run without
    # Current.user, so both keep the freedom to close conversations.
    def human_action?
      Current.user.is_a?(User) && Current.executed_by.blank?
    end

    def blocks_resolution?(conversation)
      return false if conversation.blank? || conversation.new_record?
      return false if conversation.skip_ticket_requirement

      enabled?(conversation.account) && human_action? && missing?(conversation)
    end
  end
end
