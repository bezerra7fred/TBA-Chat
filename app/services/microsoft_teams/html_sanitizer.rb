# Teams message bodies go through the same allowlist as e-mail bodies (tags,
# attributes, dropped elements and hardened links of OutlookMail::HtmlSanitizer).
# Images differ: only inline images hosted by this very message
# (graph.microsoft.com/v1.0/chats/{chat}/messages/{message}/hostedContents/{id}/$value)
# are kept, as a signed token for the authenticated proxy; every other image,
# including external URLs, is removed. Emoji tags become their character.
class MicrosoftTeams::HtmlSanitizer < OutlookMail::HtmlSanitizer
  HOSTED_IMAGE = %r{\Ahttps://graph\.microsoft\.com/v1\.0/chats/([^/?#]+)/messages/(\d{1,20})/hostedContents/([^/?#]+)/\$value\z}
  TEAMS_SRC = 'data-teams-src'.freeze
  ATTRIBUTES = (OutlookMail::HtmlSanitizer::ATTRIBUTES - OutlookMail::HtmlSanitizer::INTERNAL_ATTRIBUTES + [TEAMS_SRC]).freeze
  SPOOFABLE = (OutlookMail::HtmlSanitizer::INTERNAL_ATTRIBUTES + [TEAMS_SRC]).freeze

  def self.call(html, user:, chat_id:, message_id:)
    new(html, user, chat_id, message_id).call
  end

  def initialize(html, user, chat_id, message_id)
    super(html, user)
    @chat_id = chat_id
    @message_id = message_id
  end

  def call
    fragment = Loofah.html5_fragment(@html)
    fragment.css(DROPPED.join(',')).each(&:remove)
    fragment.css(SPOOFABLE.map { |name| "[#{name}]" }.join(',')).each do |node|
      SPOOFABLE.each { |name| node.remove_attribute(name) }
    end
    self.class.replace_emoji(fragment)
    fragment.css('img').each { |img| keep_hosted_image(img) }

    clean = Rails::HTML::Sanitizer.best_supported_vendor.safe_list_sanitizer.new.sanitize(fragment.to_html, tags: TAGS, attributes: ATTRIBUTES)
    { html: harden_links(clean), blocked_images: @blocked_images }
  end

  def self.replace_emoji(fragment)
    fragment.css('emoji').each { |node| node.replace(Nokogiri::XML::Text.new(node['alt'].to_s, fragment.document)) }
  end

  private

  def keep_hosted_image(img)
    src = img['src'].to_s.strip
    return img.remove if src.empty?

    match = HOSTED_IMAGE.match(src)
    if match && CGI.unescape(match[1]) == @chat_id && match[2] == @message_id
      hosted_id = CGI.unescape(match[3])
      %w[src srcset].each { |name| img.remove_attribute(name) }
      img[TEAMS_SRC] = MicrosoftTeams::HostedContent.token_for(@user, @chat_id, @message_id, hosted_id)
    else
      img.remove
      @blocked_images += 1
    end
  end
end
