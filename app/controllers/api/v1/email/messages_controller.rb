# Listing comes from the local cache (keyset paginated); search, reading and every
# write go live to Graph for the signed-in user's own mailbox (/me).
class Api::V1::Email::MessagesController < Api::V1::Email::BaseController
  PER_PAGE = 25
  MAX_RECIPIENTS = 50
  MAX_ADDRESS = 320
  MAX_SUBJECT = 255
  MAX_BODY = 100_000
  MAX_QUERY = 200
  SEARCH_PURPOSE = :outlook_mail_search
  SEARCH_CURSOR_TTL = 15.minutes
  READ_SELECT = 'id,subject,from,toRecipients,ccRecipients,receivedDateTime,isRead,hasAttachments,body'.freeze
  SEARCH_SELECT = 'id,subject,from,toRecipients,receivedDateTime,isRead,hasAttachments,bodyPreview'.freeze
  ATTACHMENT_SELECT = 'id,name,contentType,size,isInline'.freeze
  HTML_BODY = { 'Prefer' => 'outlook.body-content-type="html"' }.freeze

  class InvalidField < StandardError; end

  before_action :message_id, only: [:show, :update, :reply, :reply_all, :forward]
  rescue_from InvalidField, with: ->(error) { render_invalid(error.message) }

  def index
    folder = OutlookMail::Folders.valid!(params[:folder])
    params[:q].present? || params[:search_cursor].present? ? render_search(folder) : render_cached(folder)
  end

  def show
    message = graph.get("/me/messages/#{message_id}", query: { '$select' => READ_SELECT }, headers: HTML_BODY)
    attachments = graph.get("/me/messages/#{message_id}/attachments", query: { '$select' => ATTACHMENT_SELECT })
    render json: message_json(message).merge(attachments: (attachments['value'] || []).map { |item| attachment_json(item) })
  end

  def create
    recipients = validated_recipients(%i[to cc bcc])
    validate_text!

    graph.post('/me/sendMail', { message: outgoing_message(recipients).merge(subject: params[:subject].to_s), saveToSentItems: true })
    after_send
  end

  def update
    is_read = ActiveModel::Type::Boolean.new.cast(params.fetch(:is_read, nil))
    raise InvalidField, 'is_read' if is_read.nil?

    graph.patch("/me/messages/#{message_id}", { isRead: is_read })
    update_cached_read_state(is_read)
    render json: { id: message_id, is_read: is_read }
  end

  def reply
    respond_with_comment('reply')
  end

  def reply_all
    respond_with_comment('replyAll')
  end

  def forward
    recipients = validated_recipients(%i[to])
    validate_text!(subject: false)

    graph.post("/me/messages/#{message_id}/forward", { comment: params[:body].to_s, toRecipients: address_list(recipients[:to]) })
    after_send
  end

  private

  def message_id
    @message_id ||= OutlookMail::GraphClient.valid_id!(params[:id])
  end

  def render_cached(folder)
    connection # 404 without a connection
    scope = current_user.outlook_mail_items.where(folder: folder).newest_first
    cursor = decode_cursor(params[:cursor])
    scope = scope.where(received_at: ...cursor[:t]).or(scope.where(received_at: cursor[:t], id: ...cursor[:i])) if cursor
    items = scope.limit(PER_PAGE + 1).to_a
    next_cursor = encode_cursor(items[PER_PAGE - 1]) if items.size > PER_PAGE
    render json: { messages: items.first(PER_PAGE).map(&:as_list_json), next_cursor: next_cursor, source: 'cache' }
  end

  # Search goes to Graph and is never persisted; the next page link is signed per user.
  def render_search(folder)
    page = params[:search_cursor].present? ? graph.get_link(verified_search_link) : graph.get(search_path(folder), query: search_query)
    render json: { messages: (page['value'] || []).map { |item| search_item_json(folder, item) },
                   search_cursor: sign_search_link(page['@odata.nextLink']), source: 'graph' }
  end

  def search_path(folder)
    "/me/mailFolders/#{folder}/messages"
  end

  def search_query
    # Quotes and backslashes would break out of the KQL phrase.
    query = params[:q].to_s.tr('"\\', ' ').squish.first(MAX_QUERY)
    raise ActionController::BadRequest if query.blank?

    { '$search' => "\"#{query}\"", '$select' => SEARCH_SELECT, '$top' => PER_PAGE }
  end

  def verified_search_link
    link = search_encryptor.decrypt_and_verify(params[:search_cursor].to_s, purpose: search_purpose)
    raise ActionController::BadRequest if link.blank?

    link
  rescue ActiveSupport::MessageEncryptor::InvalidMessage
    raise ActionController::BadRequest
  end

  def respond_with_comment(action)
    validate_text!(subject: false)
    graph.post("/me/messages/#{message_id}/#{action}", { comment: params[:body].to_s })
    after_send
  end

  def after_send
    OutlookMail::SyncConnectionJob.set(wait: 5.seconds).perform_later(connection.id)
    head :accepted
  end

  def validate_text!(subject: true)
    raise InvalidField, 'subject' if subject && params[:subject].to_s.length > MAX_SUBJECT
    raise InvalidField, 'body' if params[:body].to_s.length > MAX_BODY
  end

  def validated_recipients(fields)
    result = fields.index_with { |field| recipient_param(field) }
    invalid = fields.find { |field| result[field].any? { |address| !valid_address?(address) } }
    raise InvalidField, invalid.to_s if invalid
    raise InvalidField, 'to' if result[:to].empty?
    raise InvalidField, 'recipients' if result.values.sum(&:size) > MAX_RECIPIENTS

    result
  end

  def recipient_param(field)
    Array(params[field]).map { |value| value.to_s.strip }.compact_blank.uniq
  end

  def valid_address?(address)
    address.length <= MAX_ADDRESS && address.match?(URI::MailTo::EMAIL_REGEXP)
  end

  def outgoing_message(recipients)
    {
      body: { contentType: 'Text', content: params[:body].to_s },
      toRecipients: address_list(recipients[:to]),
      ccRecipients: address_list(recipients[:cc]),
      bccRecipients: address_list(recipients[:bcc])
    }
  end

  def address_list(addresses)
    Array(addresses).map { |address| { emailAddress: { address: address } } }
  end

  def update_cached_read_state(is_read)
    item = current_user.outlook_mail_items.find_by(graph_id: message_id)
    return if item.nil? || item.is_read == is_read

    item.update!(is_read: is_read)
    state = current_user.outlook_sync_states.find_by(folder: item.folder)
    state&.update!(unread_count: [state.unread_count + (is_read ? -1 : 1), 0].max)
  end

  def message_json(message)
    sanitized = OutlookMail::HtmlSanitizer.call(message.dig('body', 'content'), user: current_user)
    {
      id: message['id'], subject: message['subject'], from: address_json(message['from']),
      to: Array(message['toRecipients']).map { |entry| address_json(entry) },
      cc: Array(message['ccRecipients']).map { |entry| address_json(entry) },
      received_at: message['receivedDateTime'], is_read: message['isRead'] ? true : false,
      has_attachments: message['hasAttachments'] ? true : false,
      body_html: sanitized[:html], blocked_images: sanitized[:blocked_images]
    }
  end

  def attachment_json(attachment)
    { id: attachment['id'], name: attachment['name'], content_type: attachment['contentType'],
      size: attachment['size'], is_inline: attachment['isInline'] ? true : false }
  end

  def search_item_json(folder, item)
    source = OutlookMail::Folders::OUTGOING.include?(folder) ? Array(item['toRecipients']).first : item['from']
    {
      id: item['id'], folder: folder, subject: item['subject'], from: address_json(source),
      received_at: item['receivedDateTime'], is_read: item['isRead'] ? true : false,
      has_attachments: item['hasAttachments'] ? true : false, preview: item['bodyPreview'].to_s.first(255)
    }
  end

  def address_json(entry)
    address = (entry || {})['emailAddress'] || {}
    { name: address['name'], address: address['address'] }
  end

  def encode_cursor(item)
    Base64.urlsafe_encode64({ t: item.received_at.utc.iso8601(6), i: item.id }.to_json, padding: false)
  end

  def decode_cursor(value)
    return if value.blank?

    data = JSON.parse(Base64.urlsafe_decode64(value.to_s))
    { t: Time.iso8601(data.fetch('t')), i: Integer(data.fetch('i')) }
  rescue ArgumentError, JSON::ParserError, KeyError, TypeError
    raise ActionController::BadRequest
  end

  # The Graph next link carries the search term, so the cursor is encrypted (not
  # just signed): it must stay unreadable in request logs and browser history.
  def sign_search_link(link)
    link.present? ? search_encryptor.encrypt_and_sign(link, expires_in: SEARCH_CURSOR_TTL, purpose: search_purpose) : nil
  end

  def search_purpose
    "#{SEARCH_PURPOSE}:#{current_user.id}"
  end

  def search_encryptor
    key = Rails.application.key_generator.generate_key(SEARCH_PURPOSE.to_s, ActiveSupport::MessageEncryptor.key_len('aes-256-gcm'))
    ActiveSupport::MessageEncryptor.new(key, cipher: 'aes-256-gcm')
  end
end
