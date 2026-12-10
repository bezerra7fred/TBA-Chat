# frozen_string_literal: true

# rubocop:disable Style/ClassAndModuleChildren
module CustomExceptions::Conversation
  class TicketRequired < CustomExceptions::Base
    def message
      I18n.t('errors.conversations.ticket_required_to_resolve')
    end

    def to_hash
      { error: message, error_code: Conversations::TicketRequirement::ERROR_CODE }
    end

    def http_status
      :unprocessable_entity
    end
  end
end
# rubocop:enable Style/ClassAndModuleChildren
