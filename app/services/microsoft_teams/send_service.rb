# Sends one plain text message to a Teams chat, at most once per client_ref.
#
# The outgoing row is created as pending before the single POST; a repeated
# client_ref returns that row instead of posting again. There is no automatic
# retry: a timeout, a network error or a 5xx may have reached Teams, so the
# message becomes "uncertain" until the thread shows it (resolve_uncertain).
# 403 is a permanent failure (missing permission); 429 fails with retry_at.
# The text itself is never stored, only a keyed digest.
class MicrosoftTeams::SendService
  MAX_LENGTH = 4000
  STALE_PENDING = 1.minute
  MATCH_WINDOW = 2.minutes
  PREVIEW_LENGTH = MicrosoftTeams::SyncService::PREVIEW_LENGTH

  class InvalidMessage < StandardError
    attr_reader :field

    def initialize(field)
      @field = field
      super("invalid #{field}")
    end
  end

  class ClientRefConflict < StandardError; end

  def initialize(connection, chat)
    @connection = connection
    @chat = chat
    @user = connection.user
  end

  def call(client_ref:, text:)
    text = text.to_s
    raise InvalidMessage, 'client_ref' unless client_ref.is_a?(String) && TeamsOutgoingMessage::UUID.match?(client_ref)
    raise InvalidMessage, 'text' if text.strip.empty? || text.length > MAX_LENGTH

    message, created = claim(client_ref, TeamsOutgoingMessage.digest(text))
    created ? deliver(message, text) : message
  end

  # Called with the newest page of the thread: an uncertain message whose text
  # and author match a message posted around the send attempt was delivered.
  def self.resolve_uncertain(chat, graph_messages, ms_user_id)
    chat.outgoing_messages.pending.where(created_at: ...STALE_PENDING.ago).find_each { |message| message.update!(status: :uncertain) }
    open = chat.outgoing_messages.uncertain.order(:created_at).to_a
    return if open.empty?

    claimed = chat.outgoing_messages.sent.where.not(graph_id: nil).pluck(:graph_id).to_set
    candidates = graph_messages.select { |message| MicrosoftTeams::MessagePresenter.from_id(message) == ms_user_id && ms_user_id.present? }
    open.each { |outgoing| match_uncertain(outgoing, candidates, claimed) }
  end

  def self.match_uncertain(outgoing, candidates, claimed)
    found = candidates.find { |message| same_message?(outgoing, message, claimed) }
    return unless found

    claimed << found['id'].to_s
    outgoing.update!(status: :sent, graph_id: found['id'].to_s.first(64), sent_at: Time.zone.parse(found['createdDateTime']),
                     error_code: nil, retry_at: nil)
  end

  def self.same_message?(outgoing, message, claimed)
    created = Time.zone.parse(message['createdDateTime'].to_s)
    return false if created.nil? || claimed.include?(message['id'].to_s) || created < outgoing.created_at - MATCH_WINDOW

    digest = TeamsOutgoingMessage.digest(MicrosoftTeams::MessagePresenter.message_text(message))
    ActiveSupport::SecurityUtils.secure_compare(digest, outgoing.content_digest)
  rescue ArgumentError
    false
  end

  private

  def claim(client_ref, digest)
    existing = @user.teams_outgoing_messages.find_by(client_ref: client_ref)
    return [verify_same(existing, digest), false] if existing

    [@user.teams_outgoing_messages.create!(teams_chat: @chat, client_ref: client_ref, content_digest: digest, status: :pending), true]
  rescue ActiveRecord::RecordNotUnique, ActiveRecord::RecordInvalid
    existing = @user.teams_outgoing_messages.find_by(client_ref: client_ref)
    raise ClientRefConflict unless existing

    [verify_same(existing, digest), false]
  end

  # A client_ref belongs to one text in one chat; reusing it for another is a client bug.
  def verify_same(existing, digest)
    same = existing.teams_chat_id == @chat.id && ActiveSupport::SecurityUtils.secure_compare(existing.content_digest, digest)
    raise ClientRefConflict unless same

    existing
  end

  def deliver(message, text)
    body = { body: { contentType: 'text', content: text } }
    response = MicrosoftTeams::GraphClient.new(@connection).post("/chats/#{@chat.graph_id}/messages", body)
    mark_sent(message, response, text)
  rescue OutlookMail::GraphClient::Throttled => e
    e.status == 429 ? failed(message, 'throttled', retry_at: e.retry_after.seconds.from_now) : uncertain(message, "graph_#{e.status}")
  rescue OutlookMail::GraphClient::NotFound
    failed(message, 'not_found')
  rescue OutlookMail::GraphClient::Error => e
    graph_failure(message, e)
  rescue MicrosoftTeams::TokenService::ConnectionExpired
    failed(message, 'connection_expired')
  rescue MicrosoftTeams::TokenService::RefreshFailed
    failed(message, 'refresh_failed')
  end

  def graph_failure(message, error)
    return uncertain(message, error.code == 'timeout' ? 'timeout' : "graph_#{error.status}") if error.status >= 500
    return failed(message, 'permission') if error.status == 403
    return failed(message, 'connection_expired') if error.status == 401

    failed(message, "graph_#{error.status}")
  end

  def mark_sent(message, response, text)
    sent_at = parse_time(response['createdDateTime']) || Time.current
    message.update!(status: :sent, graph_id: response['id'].to_s.first(64).presence, sent_at: sent_at)
    if @chat.last_message_at.nil? || sent_at >= @chat.last_message_at
      @chat.update!(last_message_preview: TeamsOutgoingMessage.normalize(text).first(PREVIEW_LENGTH), last_message_at: sent_at,
                    last_message_from_me: true)
    end
    message
  end

  def failed(message, code, retry_at: nil)
    message.update!(status: :failed, error_code: code, retry_at: retry_at)
    message
  end

  def uncertain(message, code)
    message.update!(status: :uncertain, error_code: code)
    message
  end

  def parse_time(value)
    value.present? ? Time.zone.parse(value.to_s) : nil
  rescue ArgumentError
    nil
  end
end
