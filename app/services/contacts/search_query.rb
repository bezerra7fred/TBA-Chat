# Contact search behind GET /contacts/search: name, email, phone or identifier
# containing the text, plus numbers typed in local formats ("(11) 98765-4321",
# "011 98765-4321") matched to the stored E.164 number with or without +55.
class Contacts::SearchQuery
  PHONE_QUERY = /\A[\d\s().+\-]+\z/
  MIN_PHONE_DIGITS = 4

  def self.call(contacts, query)
    new(contacts, query).call
  end

  def initialize(contacts, query)
    @contacts = contacts
    @query = query.to_s.strip
  end

  def call
    matches = contacts.where(
      'name ILIKE :search OR email ILIKE :search OR phone_number ILIKE :search OR contacts.identifier LIKE :search',
      search: "%#{query}%"
    )
    phone_query? ? matches.or(phone_matches) : matches
  end

  private

  attr_reader :contacts, :query

  def phone_query?
    query.match?(PHONE_QUERY) && query.gsub(/\D/, '').length >= MIN_PHONE_DIGITS
  end

  def phone_matches
    digits = query.gsub(/\D/, '').sub(/\A0+/, '')
    normalized = Contacts::PhoneNumberNormalizer.normalize(query)
    candidates = normalized ? Contacts::PhoneNumberNormalizer.brazil_variants(normalized) : []
    contacts.where('phone_number LIKE :digits', digits: "%#{digits}%").or(contacts.where(phone_number: candidates))
  end
end
