# Microsoft Graph client of the personal Teams chats. It shares the response
# handling of OutlookMail::GraphClient (401 retry with a fresh token, 404,
# 429/503/504 with Retry-After) but uses the Teams token, short timeouts and a
# strict path allowlist: the user's own /me/chats, plus the two operations Graph
# only publishes under /chats/{id} (sending a message and reading an inline
# image of a message). Every chat id comes from the user's own synced chats.
class MicrosoftTeams::GraphClient < OutlookMail::GraphClient
  OPEN_TIMEOUT = 3
  READ_TIMEOUT = 8
  CHAT_ID = /\A[A-Za-z0-9:@._-]{1,256}\z/
  MESSAGE_ID = /\A\d{1,20}\z/
  HOSTED_CONTENT_ID = %r{\A[A-Za-z0-9+/=_-]{1,2048}\z}
  CHAT = '[A-Za-z0-9:@._-]{1,256}'.freeze
  GET_PATHS = [
    %r{\A/me\z},
    %r{\A/me/chats\z},
    %r{\A/me/chats/#{CHAT}(?:/members|/messages)?\z},
    %r{\A/chats/#{CHAT}/messages/\d{1,20}/hostedContents/[A-Za-z0-9%._-]{1,4096}/\$value\z}
  ].freeze
  POST_PATHS = [%r{\A/chats/#{CHAT}/messages\z}].freeze

  def self.chat_id!(id)
    raise NotFound, 404 unless id.is_a?(String) && CHAT_ID.match?(id)

    id
  end

  def self.message_id!(id)
    raise NotFound, 404 unless id.is_a?(String) && MESSAGE_ID.match?(id)

    id
  end

  def self.hosted_content_id!(id)
    raise NotFound, 404 unless id.is_a?(String) && HOSTED_CONTENT_ID.match?(id)

    id
  end

  def self.hosted_content_path(chat_id, message_id, hosted_content_id)
    "/chats/#{chat_id!(chat_id)}/messages/#{message_id!(message_id)}/hostedContents/" \
      "#{ERB::Util.url_encode(hosted_content_id!(hosted_content_id))}/$value"
  end

  # rubocop:disable Lint/MissingSuper
  def initialize(connection)
    @connection = connection
    @tokens = MicrosoftTeams::TokenService.new(connection)
  end
  # rubocop:enable Lint/MissingSuper

  def get(path, query: {}, headers: {})
    request(:get, url_for(:get, path), { query: query, headers: headers })
  end

  def get_raw(path)
    request(:get, url_for(:get, path), {}, raw: true)
  end

  # Follows @odata.nextLink values. Without chat_id the link must page the user's
  # chat list; with it, the messages of that one chat. Graph may write the owner
  # as /me or /users/{own id}, and messages also under /chats/{id}.
  def get_link(link, chat_id: nil, headers: {})
    uri = URI.parse(link.to_s)
    valid = uri.scheme == 'https' && uri.host == 'graph.microsoft.com' && uri.port == 443 && uri.userinfo.nil? &&
            link_paths(chat_id).include?(CGI.unescape(uri.path.to_s).downcase)
    raise Error.new(400, 'invalid_link') unless valid

    request(:get, link.to_s, { headers: headers })
  rescue URI::InvalidURIError
    raise Error.new(400, 'invalid_link')
  end

  def post(path, body)
    request(:post, url_for(:post, path), { body: body.to_json, headers: { 'Content-Type' => 'application/json' } })
  end

  def patch(_path, _body)
    raise ArgumentError, 'Teams chats are read and replied to only'
  end

  private

  def link_paths(chat_id)
    owners = ['/v1.0/me']
    owners << "/v1.0/users/#{@connection.ms_user_id}" if @connection.ms_user_id.present?
    paths = if chat_id
              owners.map { |owner| "#{owner}/chats/#{self.class.chat_id!(chat_id)}/messages" } << "/v1.0/chats/#{chat_id}/messages"
            else
              owners.map { |owner| "#{owner}/chats" }
            end
    paths.map(&:downcase)
  end

  def url_for(verb, path)
    allowed = verb == :post ? POST_PATHS : GET_PATHS
    raise ArgumentError, 'path not allowed for Teams chats' unless allowed.any? { |pattern| pattern.match?(path.to_s) }

    "#{BASE_URL}#{path}"
  end

  # Short timeouts: a slow Graph answer becomes a clear 504 instead of holding
  # the request. A timeout is reported apart from other network failures.
  def perform(verb, url, options, force_refresh:)
    token = @tokens.access_token(force_refresh: force_refresh)
    http_options = { headers: (options[:headers] || {}).merge('Authorization' => "Bearer #{token}"),
                     open_timeout: OPEN_TIMEOUT, read_timeout: READ_TIMEOUT }
    http_options[:query] = options[:query] if options[:query].present?
    http_options[:body] = options[:body] if options[:body]
    HTTParty.public_send(verb, url, http_options)
  rescue Net::OpenTimeout, Net::ReadTimeout
    raise Error.new(504, 'timeout')
  rescue SocketError, OpenSSL::SSL::SSLError, Errno::ECONNRESET, Errno::ECONNREFUSED
    raise Error.new(503, 'network')
  end
end
