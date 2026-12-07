# Signed, user-bound tokens for remote e-mail images and the SSRF-safe fetch behind
# the authenticated image proxy. Only raster images up to MAX_BYTES are served.
module OutlookMail::ImageProxy
  TOKEN_TTL = 1.hour
  PURPOSE = :outlook_mail_image
  MAX_BYTES = 5.megabytes
  CONTENT_TYPES = %w[image/png image/jpeg image/gif image/webp image/bmp].freeze

  class InvalidToken < StandardError; end

  module_function

  def token_for(user, url)
    verifier.generate({ 'u' => user.id, 'url' => url }, expires_in: TOKEN_TTL, purpose: PURPOSE)
  end

  def url_for!(user, token)
    data = verifier.verified(token.to_s, purpose: PURPOSE)
    raise InvalidToken unless data.is_a?(Hash) && data['u'] == user.id && data['url'].is_a?(String)

    uri = URI.parse(data['url'])
    raise InvalidToken unless %w[http https].include?(uri.scheme) && uri.userinfo.nil?

    data['url']
  rescue ActiveSupport::MessageVerifier::InvalidSignature, URI::InvalidURIError
    raise InvalidToken
  end

  def fetch(url, &)
    SafeFetch.fetch(url, max_bytes: MAX_BYTES, open_timeout: 3, read_timeout: 5,
                         allowed_content_type_prefixes: [], allowed_content_types: CONTENT_TYPES,
                         headers: { 'User-Agent' => 'TBA-Chat-ImageProxy', 'Accept' => CONTENT_TYPES.join(', ') }, &)
  end

  def verifier
    Rails.application.message_verifier(PURPOSE)
  end
end
