require 'net/http'
require 'uri'

class Evolution::SendReactionService
  TIMEOUT_SECONDS = 5
  WAID_PREFIX = 'WAID:'.freeze
  WAID_PREFIX_PATTERN = /\A#{Regexp.escape(WAID_PREFIX)}/

  def initialize(message:, emoji:)
    @message = message
    @emoji = emoji.to_s
  end

  def perform
    return false unless configured?

    response = http_client.request(request)

    unless response.is_a?(Net::HTTPSuccess)
      Rails.logger.warn(
        "[Evolution] reaction not sent for message #{message.id}: HTTP #{response.code}"
      )
    end

    response.is_a?(Net::HTTPSuccess)
  rescue Timeout::Error, SocketError, Errno::ECONNREFUSED, Errno::EHOSTUNREACH,
         OpenSSL::SSL::SSLError, URI::InvalidURIError => e
    Rails.logger.warn(
      "[Evolution] reaction request failed for message #{message.id}: #{e.class}"
    )
    false
  end

  # The Evolution/Baileys contract uses the target WhatsApp message key. An
  # empty reaction removes the agent's reaction.
  def payload
    {
      key: {
        remoteJid: remote_jid,
        fromMe: message.outgoing?,
        id: whatsapp_message_id
      },
      reaction: emoji
    }
  end

  private

  attr_reader :message, :emoji

  def configured?
    base_url.present? && instance.present? && api_key.present? &&
      remote_jid.present? && whatsapp_message_id.present?
  end

  def request
    request = Net::HTTP::Post.new(uri.request_uri, request_headers)
    request.body = payload.to_json
    request
  end

  def http_client
    client = Net::HTTP.new(uri.host, uri.port)
    client.use_ssl = uri.scheme == 'https'
    client.open_timeout = TIMEOUT_SECONDS
    client.read_timeout = TIMEOUT_SECONDS
    client
  end

  def request_headers
    {
      'Content-Type' => 'application/json',
      'apikey' => api_key
    }
  end

  def uri
    URI.parse(endpoint)
  end

  def endpoint
    "#{base_url.to_s.chomp('/')}/message/sendReaction/#{CGI.escape(instance)}"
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

  def remote_jid
    candidates = jid_candidates

    jid_ending_with(candidates, '@g.us') ||
      jid_ending_with(candidates, '@s.whatsapp.net') ||
      phone_jid_from_number(message.conversation&.contact&.phone_number) ||
      jid_ending_with(candidates, '@lid')
  end

  def jid_candidates
    contact = message.conversation&.contact
    contact_inbox = message.conversation&.contact_inbox
    [contact&.identifier, contact_inbox&.source_id].compact_blank
  end

  def jid_ending_with(candidates, suffix)
    candidates.find { |value| value.end_with?(suffix) }
  end

  def phone_jid_from_number(phone_number)
    digits = phone_number.to_s.gsub(/\D/, '')
    "#{digits}@s.whatsapp.net" if digits.present?
  end

  def whatsapp_message_id
    message.source_id.to_s.sub(WAID_PREFIX_PATTERN, '')
  end
end
