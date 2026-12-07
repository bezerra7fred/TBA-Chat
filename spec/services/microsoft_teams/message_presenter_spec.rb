require 'rails_helper'

RSpec.describe MicrosoftTeams::MessagePresenter do
  let(:user) { create(:user) }
  let(:chat) { create(:teams_chat, user: user, graph_id: '19:one@thread.v2') }
  let(:hosted_url) { 'https://graph.microsoft.com/v1.0/chats/19:one@thread.v2/messages/1700000000001/hostedContents/aWQ9eF8w/$value' }

  def message(content, **extra)
    { 'id' => '1700000000001', 'messageType' => 'message', 'createdDateTime' => '2026-12-07T10:00:00Z',
      'from' => { 'user' => { 'id' => 'other-id', 'displayName' => 'Pessoa' } },
      'body' => { 'contentType' => 'html', 'content' => content } }.merge(extra)
  end

  def present(raw)
    described_class.as_json(raw, user: user, chat: chat, ms_user_id: 'me-id')
  end

  it 'sanitizes the body like an e-mail and hardens links' do
    json = present(message('<p onclick="x()">Oi <script>alert(1)</script><a href="javascript:alert(1)">a</a>' \
                           '<a href="https://example.test">b</a><emoji alt="👍"></emoji></p>'))

    expect(json).to include(type: 'message', from: { name: 'Pessoa' }, from_me: false)
    expect(json[:body_html]).not_to include('script', 'onclick', 'javascript')
    expect(json[:body_html]).to include('👍', 'rel="noopener noreferrer nofollow"', 'target="_blank"')
  end

  it 'keeps only inline images of this very message, as proxy tokens' do
    other_message = hosted_url.sub('1700000000001', '1700000000002')
    other_chat = hosted_url.sub('19:one', '19:other')
    json = present(message("<img src=\"#{hosted_url}\"><img src=\"https://evil.test/x.png\"><img src=\"#{other_message}\">" \
                           "<img src=\"#{other_chat}\"><img data-teams-src=\"forged\">"))
    fragment = Nokogiri::HTML5.fragment(json[:body_html])
    tokens = fragment.css('img').filter_map { |img| img['data-teams-src'] }

    expect(fragment.css('img[src]')).to be_empty
    expect(tokens.size).to eq(1)
    expect(MicrosoftTeams::HostedContent.ids_for!(user, tokens.first)).to eq(['19:one@thread.v2', '1700000000001', 'aWQ9eF8w'])
    expect(json[:blocked_images]).to eq(3)
    expect(json[:body_html]).not_to include('evil.test', 'forged')
  end

  it 'lists SharePoint/OneDrive files as https links only and counts the rest as unsupported' do
    json = present(message('<attachment id="a"></attachment>', 'attachments' => [
                             { 'contentType' => 'reference', 'name' => 'Contrato.docx', 'contentUrl' => 'https://tenant.sharepoint.com/c.docx' },
                             { 'contentType' => 'reference', 'name' => 'x', 'contentUrl' => 'javascript:alert(1)' },
                             { 'contentType' => 'application/vnd.microsoft.card.adaptive', 'content' => '{}' }
                           ]))

    expect(json[:attachments]).to eq([{ name: 'Contrato.docx', url: 'https://tenant.sharepoint.com/c.docx' }])
    expect(json[:unsupported]).to eq(2)
  end

  it 'escapes plain text bodies and marks my own, deleted and system messages' do
    text = present(message('<b>1 < 2</b>', 'body' => { 'contentType' => 'text', 'content' => "<b>1 < 2</b>\nfim" },
                                           'from' => { 'user' => { 'id' => 'me-id' } }))
    deleted = present(message('apagada', 'deletedDateTime' => '2026-12-07T10:01:00Z'))
    system = present(message('<systemEventMessage/>', 'messageType' => 'systemEventMessage'))

    expect(text).to include(from_me: true, body_html: '&lt;b&gt;1 &lt; 2&lt;/b&gt;<br>fim')
    expect(deleted).to include(type: 'deleted').and(satisfy { |json| !json.key?(:body_html) })
    expect(system).to include(type: 'system').and(satisfy { |json| !json.key?(:body_html) })
  end

  it 'reduces html to the plain text used by previews and digests' do
    expect(described_class.plain_text("<p>Olá&nbsp;<b>mundo</b></p>\n<p><emoji alt=\"🙂\"></emoji></p>")).to eq('Olá mundo 🙂')
  end
end
