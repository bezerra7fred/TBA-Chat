# Lists the contacts that take part in a WhatsApp group conversation so the
# composer can mention them. The app never stores the group roster, so the list
# is derived from the incoming messages of this conversation only, keyed by
# phone: a participant of another group or account can never leak in.
class Messages::GroupParticipantDirectory
  # Group conversations are long; the roster is read from a recent window of
  # messages instead of scanning the whole history on every picker opening.
  SCAN_LIMIT = 1000

  def initialize(conversation:)
    @conversation = conversation
  end

  def contacts
    return [] unless group_conversation?

    participants.map { |participant| payload(participant) }
  end

  private

  attr_reader :conversation

  def group_conversation?
    identifier = conversation.contact&.identifier || conversation.contact_inbox&.source_id
    identifier.to_s.downcase.end_with?('@g.us')
  end

  # Phone => participant, keeping the most recent display name seen.
  def participants
    @participants ||= begin
      found = {}
      scanned_contents.each do |content|
        match = content.to_s.match(Messages::GroupParticipantResolver::PREFIX_PATTERN)
        next unless match

        phone = match[:phone].gsub(/\D/, '')
        next unless phone.length.between?(Messages::GroupParticipantResolver::MIN_PHONE_DIGITS,
                                          Messages::GroupParticipantResolver::MAX_PHONE_DIGITS)

        found[phone] ||= { phone: phone, name: match[:name].strip }
      end
      found.values
    end
  end

  def scanned_contents
    Message.where(conversation_id: conversation.id)
           .incoming
           .where.not(content: nil)
           .order(id: :desc)
           .limit(SCAN_LIMIT)
           .pluck(:content)
  end

  # Saved contacts keep their current name; an unsaved participant is listed by
  # the phone and the name from the prefix, and the composer offers to save it.
  def payload(participant)
    contact = contacts_by_phone[participant[:phone]]
    contact_data = contact&.push_event_data

    {
      id: contact&.id,
      name: contact_data&.dig(:name).presence || participant[:name],
      phone_number: contact&.phone_number.presence || "+#{participant[:phone]}",
      thumbnail: contact_data&.dig(:thumbnail).to_s,
      saved: contact.present?
    }
  end

  def contacts_by_phone
    @contacts_by_phone ||= begin
      phones = participants.map { |participant| "+#{participant[:phone]}" }
      conversation.account.contacts
                  .where(phone_number: phones)
                  .index_by { |contact| contact.phone_number.to_s.gsub(/\D/, '') }
    end
  end
end
