# Thin Microsoft Graph client for the signed-in user's own mailbox (/me only).
# It never logs request or response bodies.
class OutlookMail::GraphClient
  BASE_URL = 'https://graph.microsoft.com/v1.0'.freeze
  ID_FORMAT = /\A[A-Za-z0-9\-_=]{1,512}\z/
  TIMEOUT = 20
  DEFAULT_RETRY_AFTER = 30

  class Error < StandardError
    attr_reader :status, :code

    def initialize(status, code = nil)
      @status = status
      @code = code
      super("graph request failed (#{status}#{" #{code}" if code})")
    end
  end

  class NotFound < Error; end
  class Gone < Error; end

  class Throttled < Error
    attr_reader :retry_after

    def initialize(status, retry_after)
      @retry_after = retry_after
      super(status, 'throttled')
    end
  end

  def self.valid_id!(id)
    raise NotFound, 404 unless id.is_a?(String) && ID_FORMAT.match?(id)

    id
  end

  # Single request with an explicit token (used right after the OAuth exchange).
  def self.request_with_token(token, verb, path, query: {})
    response = HTTParty.public_send(verb, "#{BASE_URL}#{path}", query: query, headers: { 'Authorization' => "Bearer #{token}" },
                                                                timeout: TIMEOUT)
    handle(response)
  end

  def self.handle(response, raw: false)
    status = response.code
    return(raw ? response : parse(response)) if status.between?(200, 299)

    code = error_code(response)
    case status
    when 404 then raise NotFound.new(status, code)
    when 410 then raise Gone.new(status, code)
    when 429, 503, 504 then raise Throttled.new(status, retry_after(response))
    else raise Error.new(status, code)
    end
  end

  def self.error_code(response)
    parse(response).dig('error', 'code').to_s.first(64).presence
  rescue JSON::ParserError, TypeError
    nil
  end

  def self.parse(response)
    body = response.body.to_s
    body.empty? ? {} : JSON.parse(body)
  end

  def self.retry_after(response)
    value = response.headers['retry-after'].to_i
    value.positive? ? [value, 3600].min : DEFAULT_RETRY_AFTER
  end

  def initialize(connection)
    @connection = connection
    @tokens = OutlookMail::TokenService.new(connection)
  end

  def get(path, query: {}, headers: {})
    request(:get, url_for(path), { query: query, headers: headers })
  end

  def get_raw(path)
    request(:get, url_for(path), {}, raw: true)
  end

  # Follows @odata.nextLink / @odata.deltaLink values, which must point back to Graph.
  def get_link(link, headers: {})
    raise Error.new(400, 'invalid_link') unless link.to_s.start_with?("#{BASE_URL}/me/")

    request(:get, link, { headers: headers })
  end

  def post(path, body)
    request(:post, url_for(path), { body: body.to_json, headers: { 'Content-Type' => 'application/json' } })
  end

  def patch(path, body)
    request(:patch, url_for(path), { body: body.to_json, headers: { 'Content-Type' => 'application/json' } })
  end

  private

  def url_for(path)
    raise ArgumentError, 'only /me paths are allowed' unless path.start_with?('/me/') || path == '/me'

    "#{BASE_URL}#{path}"
  end

  # options: query, body, headers
  def request(verb, url, options, raw: false)
    response = perform(verb, url, options, force_refresh: false)
    # One retry with a fresh token: Graph may revoke a token before its expiry.
    response = perform(verb, url, options, force_refresh: true) if response.code == 401
    raise Error.new(401, 'unauthorized') if response.code == 401

    self.class.handle(response, raw: raw)
  end

  def perform(verb, url, options, force_refresh:)
    token = @tokens.access_token(force_refresh: force_refresh)
    http_options = { headers: (options[:headers] || {}).merge('Authorization' => "Bearer #{token}"), timeout: TIMEOUT }
    http_options[:query] = options[:query] if options[:query].present?
    http_options[:body] = options[:body] if options[:body]
    HTTParty.public_send(verb, url, http_options)
  rescue Net::OpenTimeout, Net::ReadTimeout, SocketError, OpenSSL::SSL::SSLError, Errno::ECONNRESET, Errno::ECONNREFUSED
    raise Error.new(503, 'network')
  end
end
