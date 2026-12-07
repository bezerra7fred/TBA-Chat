# Server-side allowlist sanitizer for e-mail bodies. Remote images are never left
# with a src: they become signed proxy tokens that the reader loads only on request.
class OutlookMail::HtmlSanitizer
  TAGS = %w[
    a abbr b big blockquote br caption center cite code col colgroup dd del div dl dt em font
    h1 h2 h3 h4 h5 h6 hr i img ins kbd li ol p pre q s small span strike strong sub sup
    table tbody td tfoot th thead tr tt u ul
  ].freeze
  ATTRIBUTES = %w[
    href title alt width height colspan rowspan align valign dir lang border cellpadding cellspacing
    bgcolor color face size start type style data-email-src data-email-inline-src data-email-cid
  ].freeze
  INTERNAL_ATTRIBUTES = %w[data-email-src data-email-inline-src data-email-cid].freeze
  INLINE_DATA_IMAGE = %r{\Adata:image/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+\z}
  LINK_PROTOCOLS = %w[http https mailto].freeze
  MAX_IMAGE_URL = 2048
  # Removed with their content; other disallowed tags are unwrapped by the allowlist.
  DROPPED = %w[script style head title meta link base noscript template iframe frame frameset object embed applet svg math
               form input button select textarea audio video source canvas].freeze

  def self.call(html, user:)
    new(html, user).call
  end

  def initialize(html, user)
    @html = html.to_s
    @user = user
    @blocked_images = 0
  end

  def call
    fragment = Loofah.html5_fragment(@html)
    fragment.css(DROPPED.join(',')).each(&:remove)
    fragment.css(INTERNAL_ATTRIBUTES.map { |name| "[#{name}]" }.join(',')).each do |node|
      INTERNAL_ATTRIBUTES.each { |name| node.remove_attribute(name) }
    end
    fragment.css('img').each { |img| block_image(img) }

    clean = Rails::HTML::Sanitizer.best_supported_vendor.safe_list_sanitizer.new.sanitize(fragment.to_html, tags: TAGS, attributes: ATTRIBUTES)
    { html: harden_links(clean), blocked_images: @blocked_images }
  end

  private

  def block_image(img)
    src = img['src'].to_s.strip
    img.remove_attribute('src')
    img.remove_attribute('srcset')
    if src.match?(%r{\Ahttps?://}i) && src.length <= MAX_IMAGE_URL
      img['data-email-src'] = OutlookMail::ImageProxy.token_for(@user, src)
    elsif src.match?(INLINE_DATA_IMAGE)
      img['data-email-inline-src'] = src.gsub(/\s+/, '')
    elsif src.downcase.start_with?('cid:')
      img['data-email-cid'] = src[4..].to_s.first(255)
    else
      return
    end
    @blocked_images += 1
  end

  def harden_links(html)
    fragment = Loofah.html5_fragment(html)
    fragment.css('a').each do |link|
      href = link['href'].to_s.strip
      link.remove_attribute('href') unless LINK_PROTOCOLS.include?(href[/\A([a-z][a-z0-9+.-]*):/i, 1].to_s.downcase)
      link['target'] = '_blank'
      link['rel'] = 'noopener noreferrer nofollow'
    end
    fragment.to_html
  end
end
