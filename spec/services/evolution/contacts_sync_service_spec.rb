require 'rails_helper'

RSpec.describe Evolution::ContactsSyncService do
  let(:account) { create(:account) }
  let(:endpoint) { 'http://evolution.test/chat/findContacts/whatsapp' }
  let(:service) { described_class.new(account: account) }
  let(:address_book) do
    [
      { 'remoteJid' => '5511987654321@s.whatsapp.net', 'pushName' => 'Maria Silva' },
      { 'remoteJid' => '5521998765432@s.whatsapp.net', 'pushName' => nil },
      { 'remoteJid' => '120363025246125486@g.us', 'pushName' => 'Grupo' },
      { 'remoteJid' => 'status@broadcast' },
      { 'remoteJid' => '123456789012345@lid', 'pushName' => 'Sem numero' },
      { 'remoteJid' => '987654321012345@lid', 'phoneNumber' => '5531987650000@s.whatsapp.net', 'pushName' => 'Via LID' },
      { 'remoteJid' => '12345@s.whatsapp.net', 'pushName' => 'Curto' }
    ]
  end

  around do |example|
    keys = %w[EVOLUTION_API_URL EVOLUTION_INSTANCE EVOLUTION_API_KEY]
    previous = keys.index_with { |key| ENV.fetch(key, nil) }
    ENV['EVOLUTION_API_URL'] = 'http://evolution.test/'
    ENV['EVOLUTION_INSTANCE'] = 'whatsapp'
    ENV['EVOLUTION_API_KEY'] = 'test-key'
    example.run
  ensure
    keys.each { |key| previous[key].nil? ? ENV.delete(key) : ENV[key] = previous[key] }
  end

  def stub_address_book(body = address_book)
    stub_request(:post, endpoint)
      .with(body: { where: {} }, headers: { 'apikey' => 'test-key', 'Content-Type' => 'application/json' })
      .to_return(status: 200, body: body.to_json, headers: { 'Content-Type' => 'application/json' })
  end

  it 'creates the missing person contacts and ignores groups, broadcasts, bare @lid ids and short ids' do
    stub_address_book

    expect(service.perform).to eq(created: 3, updated: 0, unchanged: 0, ignored: 4)
    expect(account.contacts.order(:phone_number).pluck(:phone_number, :name)).to eq(
      [
        ['+5511987654321', 'Maria Silva'],
        ['+5521998765432', '+5521998765432'],
        ['+5531987650000', 'Via LID']
      ]
    )
  end

  it 'changes nothing when it runs again' do
    stub_address_book
    service.perform

    expect { described_class.new(account: account).perform }.not_to(change { account.contacts.reload.pluck(:id, :name, :phone_number, :updated_at) })
    expect(account.contacts.count).to eq(3)
  end

  it 'brings a contact added to WhatsApp on the next run' do
    stub_address_book(address_book.first(1))
    service.perform
    stub_address_book(address_book.first(1) + [{ 'remoteJid' => '5541987651111@s.whatsapp.net', 'pushName' => 'Novo' }])

    expect(described_class.new(account: account).perform).to include(created: 1, unchanged: 1)
    expect(account.contacts.find_by(phone_number: '+5541987651111').name).to eq('Novo')
  end

  it 'matches a saved number with or without the mobile ninth digit' do
    saved = create(:contact, account: account, name: 'Cliente', phone_number: '+5511987654321')
    stub_address_book([{ 'remoteJid' => '551187654321@s.whatsapp.net', 'pushName' => 'Outro nome' }])

    expect(service.perform).to include(created: 0, unchanged: 1)
    expect(saved.reload.name).to eq('Cliente')
  end

  it 'replaces a name that is only the number, but never a typed name with a number' do
    numbered = create(:contact, account: account, name: '+5511987654321', phone_number: '+5511987654321')
    named = create(:contact, account: account, name: 'Joana', phone_number: '+5521998765432')
    stub_address_book(
      [
        { 'remoteJid' => '5511987654321@s.whatsapp.net', 'pushName' => 'Maria Silva' },
        { 'remoteJid' => '5521998765432@s.whatsapp.net', 'pushName' => '5521998765432' }
      ]
    )

    expect(service.perform).to include(updated: 1, unchanged: 1)
    expect(numbered.reload.name).to eq('Maria Silva')
    expect(named.reload.name).to eq('Joana')
  end

  it 'never deletes contacts missing from the address book' do
    create(:contact, account: account, name: 'Fora do WhatsApp', phone_number: '+5511911112222')
    stub_address_book([])

    expect { service.perform }.not_to(change { account.contacts.count })
  end

  it 'accepts the list wrapped in an object' do
    stub_address_book({ 'contacts' => address_book.first(1) })

    expect(service.perform).to include(created: 1)
  end

  it 'logs the shape and writes nothing when a 2xx response has no contact list' do
    allow(Rails.logger).to receive(:warn)
    stub_address_book({ 'status' => 'ok', 'data' => { 'remoteJid' => '5511987654321@s.whatsapp.net' } })

    expect(service.perform).to be_nil
    expect(account.contacts).to be_empty
    expect(Rails.logger).to have_received(:warn)
      .with('[Evolution] contacts sync skipped: unexpected response Hash(keys=2, contacts=NilClass, data=Hash)')
  end

  it 'does nothing when the Evolution API fails' do
    stub_request(:post, endpoint).to_return(status: 500, body: 'error')

    expect(service.perform).to be_nil
    expect(account.contacts).to be_empty
  end

  it 'does nothing without configuration' do
    with_modified_env EVOLUTION_API_KEY: nil do
      expect(service.perform).to be_nil
    end
    expect(a_request(:post, endpoint)).not_to have_been_made
  end
end
