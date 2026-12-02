require 'rails_helper'

describe VapidService do
  subject(:trigger) { described_class }

  describe 'execute' do
    context 'when called with default options' do
      before do
        GlobalConfig.clear_cache
      end

      it 'hit DB for the first call' do
        expect(InstallationConfig).to receive(:find_by)
        GlobalConfig.get('VAPID_KEYS')
      end

      it 'get public key from env' do
        # this gets public key
        ENV['VAPID_PUBLIC_KEY'] = 'test'
        described_class.public_key

        # this call will hit db as after_commit method will clear globalConfig cache
        expect(InstallationConfig).to receive(:find_by)
        described_class.public_key
        # subsequent calls should not hit DB
        expect(InstallationConfig).not_to receive(:find_by)
        described_class.public_key
        ENV['VAPID_PUBLIC_KEY'] = nil
      end

      it 'get private key from env' do
        # this gets private key
        ENV['VAPID_PRIVATE_KEY'] = 'test'
        described_class.private_key

        # this call will hit db as after_commit method will clear globalConfig cache
        expect(InstallationConfig).to receive(:find_by)
        described_class.private_key
        # subsequent calls should not hit DB
        expect(InstallationConfig).not_to receive(:find_by)
        described_class.private_key
        ENV['VAPID_PRIVATE_KEY'] = nil
      end

      it 'clears cache and fetch from DB next time, when clear_cache is called' do
        # this loads from DB and is cached
        GlobalConfig.get('VAPID_KEYS')

        # clears the cache
        GlobalConfig.clear_cache

        # should be loaded from DB
        expect(InstallationConfig).to receive(:find_by).with({ name: 'VAPID_KEYS' }).and_return(nil)
        GlobalConfig.get('VAPID_KEYS')
      end
    end
  end

  describe '.configured?' do
    it 'is false when no key is stored or set in the environment' do
      allow(GlobalConfig).to receive(:get).with('VAPID_KEYS').and_return({})

      with_modified_env VAPID_PUBLIC_KEY: nil, VAPID_PRIVATE_KEY: nil do
        expect(described_class.configured?).to be(false)
      end
    end

    it 'is true when the keys are stored in the database' do
      allow(GlobalConfig).to receive(:get).with('VAPID_KEYS').and_return(
        { 'VAPID_KEYS' => { 'public_key' => 'stored-public', 'private_key' => 'stored-private' } }
      )

      expect(described_class.configured?).to be(true)
    end

    it 'is true when both keys come from the environment' do
      allow(GlobalConfig).to receive(:get).with('VAPID_KEYS').and_return({})

      with_modified_env VAPID_PUBLIC_KEY: 'env-public', VAPID_PRIVATE_KEY: 'env-private' do
        expect(described_class.configured?).to be(true)
      end
    end

    it 'is false when only the public key is set in the environment' do
      allow(GlobalConfig).to receive(:get).with('VAPID_KEYS').and_return({})

      with_modified_env VAPID_PUBLIC_KEY: 'env-public', VAPID_PRIVATE_KEY: nil do
        expect(described_class.configured?).to be(false)
      end
    end
  end
end
