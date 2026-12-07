# Turns a Graph chatMessage into the JSON of the thread. Nothing is stored:
# the body is sanitized on the way out. SharePoint/OneDrive files appear only as
# links; cards, quoted replies and other attachments are counted as unsupported.
module MicrosoftTeams::MessagePresenter
  module_function

  def plain_text(html)
    fragment = Loofah.html5_fragment(html.to_s)
    MicrosoftTeams::HtmlSanitizer.replace_emoji(fragment)
    fragment.text.gsub(/[[:space:]]+/, ' ').strip
  end

  # Text of a message as typed, to compare a sent message with its digest.
  def message_text(message)
    body = message['body'] || {}
    body['contentType'].to_s.casecmp?('html') ? plain_text(body['content']) : body['content'].to_s
  end

  def from_id(message)
    message.dig('from', 'user', 'id')
  end

  def as_json(message, user:, chat:, ms_user_id:)
    sender = message.dig('from', 'user') || message.dig('from', 'application') || {}
    base = {
      id: message['id'], type: type_of(message), created_at: message['createdDateTime'],
      edited_at: message['lastEditedDateTime'], from: { name: sender['displayName'] },
      from_me: from_id(message).present? && from_id(message) == ms_user_id
    }
    base[:type] == 'message' ? base.merge(content(message, user, chat)) : base
  end

  def type_of(message)
    return 'deleted' if message['deletedDateTime'].present?

    message['messageType'] == 'message' ? 'message' : 'system'
  end

  def content(message, user, chat)
    body = message['body'] || {}
    html = body['contentType'].to_s.casecmp?('html') ? body['content'] : text_to_html(body['content'])
    sanitized = MicrosoftTeams::HtmlSanitizer.call(html, user: user, chat_id: chat.graph_id, message_id: message['id'].to_s)
    attachments = Array(message['attachments'])
    links = attachments.filter_map { |attachment| link_for(attachment) }
    { body_html: sanitized[:html], blocked_images: sanitized[:blocked_images], attachments: links,
      unsupported: attachments.size - links.size }
  end

  def text_to_html(text)
    ERB::Util.html_escape(text.to_s).gsub(/\r?\n/, '<br>')
  end

  def link_for(attachment)
    return unless attachment['contentType'] == 'reference'

    uri = URI.parse(attachment['contentUrl'].to_s)
    return unless uri.is_a?(URI::HTTPS) && uri.host.present? && uri.userinfo.nil?

    { name: attachment['name'].to_s.first(255), url: uri.to_s }
  rescue URI::InvalidURIError
    nil
  end
end
