require 'rails_helper'

RSpec.describe OutlookMail::HtmlSanitizer do
  let(:user) { create(:user) }

  def sanitize(html)
    described_class.call(html, user: user)
  end

  it 'removes scripts, event handlers and active content' do
    html = sanitize(<<~HTML)[:html]
      <p onclick="steal()">Olá</p><script>alert(1)</script>
      <img src="x" onerror="alert(2)"><svg onload="alert(3)"><circle/></svg>
      <iframe src="https://evil.test"></iframe><object data="x"></object><embed src="x">
      <form action="https://evil.test"><input name="password"></form>
      <style>body{display:none}</style><a href="javascript:alert(4)">link</a>
      <a href="data:text/html;base64,PHNjcmlwdD4=">data</a><math><mi>x</mi></math>
    HTML

    expect(html).to include('Olá')
    expect(html).not_to match(/<script|onerror|onclick|onload|<svg|<iframe|<object|<embed|<form|<input|<style|<math/i)
    expect(html).not_to include('javascript:')
    expect(html).not_to include('data:text/html')
    expect(html).not_to include('alert(1)')
  end

  it 'keeps safe formatting and hardens links' do
    html = sanitize('<table><tr><td><b>Total</b></td></tr></table><a href="https://example.test/a">site</a>')[:html]

    expect(html).to include('<b>Total</b>')
    expect(html).to include('href="https://example.test/a"')
    expect(html).to include('target="_blank"')
    expect(html).to include('rel="noopener noreferrer nofollow"')
  end

  it 'drops CSS that could overlay the app or load remote resources' do
    html = sanitize('<div style="position:fixed;top:0;background:url(https://track.test/p.gif);color:red">x</div>')[:html]

    expect(html).not_to include('position')
    expect(html).not_to include('url(')
    expect(html).not_to include('track.test')
  end

  it 'blocks remote images behind signed proxy tokens bound to the user' do
    result = sanitize('<img src="https://cdn.example.test/logo.png" srcset="https://cdn.example.test/2x.png 2x">')
    fragment = Nokogiri::HTML5.fragment(result[:html])
    img = fragment.at_css('img')

    expect(result[:blocked_images]).to eq(1)
    expect(img['src']).to be_nil
    expect(img['srcset']).to be_nil
    expect(result[:html]).not_to include('cdn.example.test')
    expect(OutlookMail::ImageProxy.url_for!(user, img['data-email-src'])).to eq('https://cdn.example.test/logo.png')
    expect { OutlookMail::ImageProxy.url_for!(create(:user), img['data-email-src']) }.to raise_error(OutlookMail::ImageProxy::InvalidToken)
  end

  it 'does not trust proxy attributes that come inside the e-mail' do
    forged = OutlookMail::ImageProxy.token_for(user, 'http://169.254.169.254/latest')
    html = sanitize(%(<img data-email-src="#{forged}" data-email-inline-src="data:image/png;base64,AAAA" alt="x">))[:html]

    expect(html).not_to include(forged)
    expect(html).not_to include('data-email-inline-src')
  end
end
