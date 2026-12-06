require 'rails_helper'

RSpec.describe ChatwootApp do
  describe 'edition checks' do
    it 'never reports a paid or cloud edition' do
      expect(described_class.chatwoot_cloud?).to be(false)
      expect(described_class.self_hosted_paid?).to be(false)
      expect(described_class.advanced_search_allowed?).to be(false)
    end

    it 'no longer exposes the paid edition hooks' do
      expect(described_class).not_to respond_to(:enterprise?, :extensions, :custom?)
    end
  end

  describe '.help_center_root' do
    it 'prefers HELPCENTER_URL over FRONTEND_URL' do
      with_modified_env HELPCENTER_URL: 'https://help.example.com', FRONTEND_URL: 'https://app.example.com' do
        expect(described_class.help_center_root).to eq('https://help.example.com')
      end
    end

    it 'falls back to FRONTEND_URL' do
      with_modified_env HELPCENTER_URL: nil, FRONTEND_URL: 'https://app.example.com' do
        expect(described_class.help_center_root).to eq('https://app.example.com')
      end
    end
  end
end
