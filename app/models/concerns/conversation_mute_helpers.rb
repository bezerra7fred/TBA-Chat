module ConversationMuteHelpers
  extend ActiveSupport::Concern

  def mute!
    return unless contact

    # Blocking a contact closes the conversation as a side effect; it is not an
    # agent resolving the conversation, so the ticket rule does not apply.
    begin
      self.skip_ticket_requirement = true
      resolved!
    ensure
      self.skip_ticket_requirement = false
    end
    contact.update(blocked: true)
    create_muted_message
  end

  def unmute!
    return unless contact

    contact.update(blocked: false)
    create_unmuted_message
  end

  def muted?
    contact&.blocked? || false
  end
end
