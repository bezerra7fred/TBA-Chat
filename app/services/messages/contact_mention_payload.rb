# Prepares the WhatsApp mention data for contacts mentioned in a group message.
# It stays behind a feature flag until the Evolution bridge forwards the fields.
class Messages::ContactMentionPayload
  JID_SUFFIX = '@s.whatsapp.net'.freeze
  MIN_PHONE_DIGITS = 7
  MAX_PHONE_DIGITS = 15

  pattr_initialize [:message!]

  def perform
    jids = (contact_jids + phone_mention_jids).uniq
    return if jids.empty?

    { jids: jids, text: text_with_numbers }
  end

  private

  def contact_ids
    @contact_ids ||= Array(message.content_attributes['mentioned_contact_ids']).map(&:to_i).uniq
  end

  # A group participant without a saved contact has no contact id: the phone
  # stored by the composer is the only way to build their JID.
  def phone_mentions
    @phone_mentions ||= Array(message.content_attributes['mentioned_contact_phones'])
  end

  def contacts
    return [] if contact_ids.blank?

    @contacts ||= message.account.contacts.where(id: contact_ids)
  end

  def contact_jids
    contacts.filter_map { |contact| jid_for(contact.phone_number) }
  end

  def phone_mention_jids
    phone_mentions.filter_map { |mention| jid_for(mention['phone']) }
  end

  def jid_for(number)
    digits = number.to_s.gsub(/\D/, '')
    return if digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS

    "#{digits}#{JID_SUFFIX}"
  end

  def text_with_numbers
    replacements = contacts.map { |contact| [contact.name.to_s, contact.phone_number] } +
                   phone_mentions.map { |mention| [mention['name'].to_s, mention['phone']] }

    replacements.reduce(message.content.to_s) do |text, (name, number)|
      next text if name.blank?

      digits = number.to_s.gsub(/\D/, '')
      next text if digits.blank?

      text.gsub("@#{name}", "@#{digits}")
    end
  end
end
