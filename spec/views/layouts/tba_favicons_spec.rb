require 'rails_helper'

describe 'layouts/_tba_favicons', type: :view do
  it 'renders every favicon from the TBA source with the shared cache version' do
    render

    expect(rendered).to include('rel="apple-touch-icon"')
    expect(rendered.scan('rel="icon"').size).to eq(5)
    expect(rendered.scan('class="favicon"').size).to eq(3)
    expect(rendered).to include('/brand-assets/tba-favicon-16x16.png?v=')
    expect(rendered).to include('/brand-assets/tba-favicon-512x512.png?v=')
  end
end
