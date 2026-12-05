require 'rails_helper'

describe TbaBranding do
  before do
    InstallationConfig.delete_all
    GlobalConfig.clear_cache
  end

  describe '.enforce!' do
    it 'creates the TBA installation configs from the source file' do
      expect { described_class.enforce! }.to change(InstallationConfig, :count).by(5)

      expect(InstallationConfig.find_by(name: 'INSTALLATION_NAME').value).to eq('TBA Chat')
      expect(InstallationConfig.find_by(name: 'BRAND_NAME').value).to eq('TBA Chat')
      expect(InstallationConfig.find_by(name: 'LOGO').value).to eq('/brand-assets/tba-front-logo.webp')
      expect(InstallationConfig.find_by(name: 'LOGO_DARK').value).to eq('/brand-assets/tba-front-logo.webp')
      expect(InstallationConfig.find_by(name: 'LOGO_THUMBNAIL').value).to eq('/brand-assets/tba-favicon-512x512.png')
    end

    it 'repairs rows left with the Chatwoot defaults' do
      create_chatwoot_defaults

      described_class.enforce!

      expect(InstallationConfig.find_by(name: 'INSTALLATION_NAME').value).to eq('TBA Chat')
      expect(InstallationConfig.find_by(name: 'LOGO').value).to eq('/brand-assets/tba-front-logo.webp')
      expect(InstallationConfig.find_by(name: 'LOGO_THUMBNAIL').value).to eq('/brand-assets/tba-favicon-512x512.png')
    end

    it 'clears the Chatwoot addresses and unlocks them for the super admin' do
      InstallationConfig.create!(name: 'BRAND_URL', value: 'https://www.chatwoot.com', locked: true)
      InstallationConfig.create!(name: 'TERMS_URL', value: 'https://www.chatwoot.com/terms-of-service', locked: true)

      described_class.enforce!

      expect(InstallationConfig.find_by(name: 'BRAND_URL').value).to eq('')
      expect(InstallationConfig.find_by(name: 'BRAND_URL').locked).to be(false)
      expect(InstallationConfig.find_by(name: 'TERMS_URL').value).to eq('')
    end

    it 'keeps a brand address that was already changed' do
      InstallationConfig.create!(name: 'PRIVACY_URL', value: 'https://tba.example/privacidade', locked: false)

      described_class.enforce!

      expect(InstallationConfig.find_by(name: 'PRIVACY_URL').value).to eq('https://tba.example/privacidade')
    end

    it 'is idempotent and leaves unrelated installation configs untouched' do
      described_class.enforce!
      unrelated = InstallationConfig.create!(name: 'UNRELATED_CONFIG', value: 'keep me', locked: true)
      snapshot = branding_rows_snapshot

      expect { described_class.enforce! }.not_to change(InstallationConfig, :count)

      expect(branding_rows_snapshot).to eq(snapshot)
      expect(unrelated.reload.value).to eq('keep me')
    end

    it 'logs and keeps the current value when a brand asset is missing' do
      InstallationConfig.create!(name: 'LOGO', value: '/brand-assets/logo.svg')
      allow(described_class).to receive(:installation_configs).and_return(
        ActiveSupport::HashWithIndifferentAccess.new('LOGO' => '/brand-assets/missing.png')
      )
      allow(described_class).to receive(:favicons).and_return([])

      expect(Rails.logger).to receive(:error).with(%r{Missing brand asset /brand-assets/missing\.png})

      described_class.enforce!

      expect(InstallationConfig.find_by(name: 'LOGO').value).to eq('/brand-assets/logo.svg')
    end
  end

  describe '.manifest' do
    it 'derives the name and the icons from the TBA source' do
      manifest = described_class.manifest

      expect(manifest[:name]).to eq('TBA Chat')
      expect(manifest[:short_name]).to eq('TBA Chat')
      expect(manifest[:icons].map { |icon| icon[:src] }).to include(
        a_string_starting_with('/brand-assets/tba-favicon-192x192.png'),
        a_string_starting_with('/brand-assets/tba-favicon-512x512.png')
      )
      expect(manifest[:icons].count { |icon| icon[:purpose] == 'any' }).to eq(3)
      expect(manifest[:icons].count { |icon| icon[:purpose] == 'monochrome' }).to eq(3)
      expect(manifest[:theme_color]).to eq('#050810')
    end
  end

  describe '.favicons' do
    it 'points every favicon at an existing TBA brand asset' do
      expect(described_class.favicons).to all(
        include('href' => a_string_matching(%r{\A/(brand-assets/tba-favicon|favicon\.ico)}))
      )
      expect(described_class.favicons).to all(satisfy { |favicon| described_class.asset_available?(favicon['href']) })
    end
  end

  describe '.asset_version' do
    it 'starts with the release marker from the branding source' do
      expect(described_class.asset_version).to start_with("#{described_class.config['asset_version']}-")
    end
  end

  describe 'wiring' do
    let(:layout) { File.read(Rails.root.join('app/views/layouts/vueapp.html.erb')) }

    it 'takes the tab title verbatim from INSTALLATION_NAME' do
      expect(layout).to include("<title><%= @global_config['INSTALLATION_NAME'] %></title>")
    end

    it 'renders the derived favicons instead of hardcoded upstream links' do
      expect(layout).to include("<%= render 'layouts/tba_favicons' %>")
      expect(layout).not_to include('tba-favicon-16x16.png')
    end

    it 'links the manifest with the shared cache version' do
      expect(layout).to include('/manifest.json?v=<%= TbaBranding.asset_version %>')
    end

    it 'does not ship the upstream static manifest that would shadow the derived route' do
      expect(Rails.public_path.join('manifest.json')).not_to exist
    end

    it 'shows no chatwoot.com address in defaults, views, mailers or translations' do
      patterns = %w[
        config/installation_config.yml
        app/controllers/**/*.rb
        app/mailers/**/*.rb
        app/views/**/*.{erb,liquid}
        app/javascript/**/i18n/locale/**/*.json
      ]
      offenders = patterns.flat_map { |pattern| Dir[Rails.root.join(pattern)] }
                          .select { |path| File.read(path).include?('chatwoot.com') }
                          .map { |path| Pathname(path).relative_path_from(Rails.root).to_s }

      expect(offenders).to eq([])
    end

    it 'is enforced after ConfigLoader on boot, seed and migrate' do
      expect(File.read(Rails.root.join('config/initializers/tba_branding.rb'))).to include('TbaBranding.enforce!')
      expect(File.read(Rails.root.join('db/seeds.rb'))).to include('TbaBranding.enforce!')
      expect(File.read(Rails.root.join('lib/tasks/db_enhancements.rake'))).to include('TbaBranding.enforce!')
    end
  end

  def create_chatwoot_defaults
    {
      'INSTALLATION_NAME' => 'Chatwoot',
      'BRAND_NAME' => 'Chatwoot',
      'LOGO' => '/brand-assets/logo.svg',
      'LOGO_DARK' => '/brand-assets/logo_dark.svg',
      'LOGO_THUMBNAIL' => '/brand-assets/logo_thumbnail.svg'
    }.each do |name, value|
      InstallationConfig.create!(name: name, value: value, locked: true)
    end
  end

  def branding_rows_snapshot
    InstallationConfig.where(name: described_class.installation_configs.keys)
                      .order(:name)
                      .map { |config| [config.name, config.value, config.updated_at] }
  end
end
