# Prepares the WhatsApp mention data for a contact mentioned in a group message.
# It stays behind a feature flag until the Evolution bridge forwards the fields.
class Messages::ContactMentionPayload
  JID_SUFFIX = '@s.whatsapp.net'.freeze

  pattr_initialize [:message!]

  def perform
    return if contact_ids.blank?

    contacts = message.account.contacts.where(id: contact_ids)
    jids = contacts.filter_map { |contact| jid_for(contact) }
    return if jids.empty?

    { jids: jids, text: text_with_numbers(contacts) }
  end

  private

  def contact_ids
    @contact_ids ||= Array(message.content_attributes['mentioned_contact_ids']).map(&:to_i).uniq
  end

  def jid_for(contact)
    number = contact.phone_number.to_s.gsub(/\D/, '')
    return if number.blank?

    "#{number}#{JID_SUFFIX}"
  end

  def text_with_numbers(contacts)
    contacts.reduce(message.content.to_s) do |text, contact|
      number = contact.phone_number.to_s.gsub(/\D/, '')
      next text if number.blank?

      name = contact.name.to_s
      next text if name.blank?

      text.gsub("@#{name}", "@#{number}")
    end
  end
end
