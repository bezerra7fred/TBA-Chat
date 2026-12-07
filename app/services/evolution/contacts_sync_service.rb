require 'net/http'
require 'uri'

# Brings the WhatsApp address book of the Evolution API instance into the
# account contacts. Safe to run again: a number already saved (in any of its
# Brazilian ninth-digit variants) is never created twice, contacts are never
# deleted, and a name typed by an agent is never replaced by a bare number.
class Evolution::ContactsSyncService
  TIMEOUT_SECONDS = 30
  MIN_DIGITS = 10
  IGNORED_JID_SUFFIXES = %w[@g.us @broadcast].freeze
  NUMBER_LIKE_NAME = /\A[\d\s().+\-]*\z/

  def initialize(account:)
    @account = account
    @counts = { created: 0, updated: 0, unchanged: 0, ignored: 0 }
  end

  def perform
    return unless configured?

    entries = fetch_entries
    return if entries.nil?

    @known = known_contacts
    entries.each { |entry| sync_entry(entry) }
    Rails.logger.info("[Evolution] contacts sync for account #{account.id}: #{counts.map { |key, value| "#{key}=#{value}" }.join(' ')}")
    counts
  end

  private

  attr_reader :account, :counts

  def sync_entry(entry)
    phone = phone_for(entry)
    return counts[:ignored] += 1 unless phone

    name = entry['pushName'].to_s.strip.presence || entry['name'].to_s.strip
    existing = Contacts::PhoneNumberNormalizer.brazil_variants(phone).filter_map { |variant| @known[variant] }.first
    existing ? update_name(existing, name) : create_contact(phone, name)
  rescue ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique
    counts[:ignored] += 1
  end

  # Only person chats with a readable number: groups, broadcast lists and
  # @lid ids without the real number cannot become a contact.
  def phone_for(entry)
    source = phone_source(entry)
    local = source.to_s.split('@').first.to_s.split(':').first.to_s.delete('+')
    return unless local.match?(/\A\d+\z/) && local.length >= MIN_DIGITS

    Contacts::PhoneNumberNormalizer.normalize("+#{local}")
  end

  def phone_source(entry)
    return unless entry.is_a?(Hash)

    jid = entry['remoteJid'].to_s.presence || entry['id'].to_s
    return if IGNORED_JID_SUFFIXES.any? { |suffix| jid.end_with?(suffix) }

    jid.end_with?('@lid') ? entry['phoneNumber'] : jid
  end

  def create_contact(phone, name)
    contact = account.contacts.create!(name: real_name?(name) ? name : phone, phone_number: phone)
    @known[contact.phone_number] = { id: contact.id, name: contact.name }
    counts[:created] += 1
  end

  def update_name(existing, name)
    return counts[:unchanged] += 1 if real_name?(existing[:name]) || !real_name?(name)

    contact = account.contacts.find_by(id: existing[:id])
    return counts[:ignored] += 1 unless contact

    contact.update!(name: name)
    existing[:name] = name
    counts[:updated] += 1
  end

  def real_name?(name)
    !name.to_s.strip.match?(NUMBER_LIKE_NAME)
  end

  def known_contacts
    account.contacts.where.not(phone_number: [nil, ''])
           .pluck(:id, :phone_number, :name)
           .to_h { |id, phone, name| [phone, { id: id, name: name }] }
  end

  def fetch_entries
    response = http_client.request(request)
    unless response.is_a?(Net::HTTPSuccess)
      Rails.logger.warn("[Evolution] contacts sync skipped: HTTP #{response.code}")
      return
    end

    body = JSON.parse(response.body.to_s)
    entries = body.is_a?(Hash) ? body['contacts'] || body['data'] : body
    return entries if entries.is_a?(Array)

    Rails.logger.warn("[Evolution] contacts sync skipped: unexpected response #{response_shape(body)}")
    nil
  rescue JSON::ParserError, Timeout::Error, SocketError, SystemCallError,
         OpenSSL::SSL::SSLError, URI::InvalidURIError => e
    Rails.logger.warn("[Evolution] contacts sync request failed: #{e.class}")
    nil
  end

  # Only types and sizes, never values: the body can carry phone numbers.
  def response_shape(body)
    return body.class.name unless body.is_a?(Hash)

    "Hash(keys=#{body.size}, contacts=#{body['contacts'].class.name}, data=#{body['data'].class.name})"
  end

  def configured?
    base_url.present? && instance.present? && api_key.present?
  end

  def request
    request = Net::HTTP::Post.new(uri.request_uri, { 'Content-Type' => 'application/json', 'apikey' => api_key })
    request.body = { where: {} }.to_json
    request
  end

  def http_client
    client = Net::HTTP.new(uri.host, uri.port)
    client.use_ssl = uri.scheme == 'https'
    client.open_timeout = TIMEOUT_SECONDS
    client.read_timeout = TIMEOUT_SECONDS
    client
  end

  def uri
    URI.parse("#{base_url.to_s.chomp('/')}/chat/findContacts/#{CGI.escape(instance)}")
  end

  def base_url
    ENV.fetch('EVOLUTION_API_URL', nil)
  end

  def instance
    ENV.fetch('EVOLUTION_INSTANCE', nil)
  end

  def api_key
    ENV.fetch('EVOLUTION_API_KEY', nil)
  end
end
