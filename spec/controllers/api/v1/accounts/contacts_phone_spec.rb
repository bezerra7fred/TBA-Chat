require 'rails_helper'

RSpec.describe 'Contacts API phone numbers', type: :request do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let(:headers) { admin.create_new_auth_token }
  let(:contacts_url) { "/api/v1/accounts/#{account.id}/contacts" }

  def response_body
    response.parsed_body
  end

  describe 'POST /contacts' do
    it 'creates a contact from a Brazilian number in a local format' do
      post contacts_url, headers: headers, params: { name: 'Maria', phone_number: '(11) 98765-4321' }, as: :json

      expect(response).to have_http_status(:success)
      expect(account.contacts.sole.phone_number).to eq('+5511987654321')
    end

    it 'does not create a duplicate when the same number comes in another format' do
      create(:contact, account: account, phone_number: '+5511987654321')

      post contacts_url, headers: headers, params: { name: 'Repetido', phone_number: '11 98765-4321' }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response_body['attributes']).to include('phone_number')
      expect(account.contacts.count).to eq(1)
    end

    it 'answers 422 with a clear message for an unreadable number' do
      post contacts_url, headers: headers, params: { name: 'Sem DDD', phone_number: '98765-4321' }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response_body['message']).to include('Phone number is invalid')
      expect(account.contacts).to be_empty
    end

    it 'still accepts an international number written with +' do
      post contacts_url, headers: headers, params: { name: 'John', phone_number: '+1 (415) 555-2671' }, as: :json

      expect(response).to have_http_status(:success)
      expect(account.contacts.sole.phone_number).to eq('+14155552671')
    end
  end

  describe 'PATCH /contacts/:id' do
    it 'saves an edited number instead of silently keeping the old one' do
      contact = create(:contact, account: account, phone_number: '+5511987654321')

      patch "#{contacts_url}/#{contact.id}", headers: headers, params: { phone_number: '21 99876-5432' }, as: :json

      expect(response).to have_http_status(:success)
      expect(contact.reload.phone_number).to eq('+5521998765432')
    end
  end

  describe 'GET /contacts/search' do
    let!(:contact) { create(:contact, account: account, name: 'Cliente', phone_number: '+5511987654321') }

    before { create(:contact, account: account, name: 'Outro', phone_number: '+5521998765432') }

    ['(11) 98765-4321', '11 98765-4321', '011 98765-4321', '+55 11 98765-4321', '98765-4321', '5511987654321'].each do |query|
      it "finds the contact by #{query.inspect}" do
        get "#{contacts_url}/search", headers: headers, params: { q: query }

        expect(response).to have_http_status(:success)
        expect(response_body['payload'].pluck('id')).to eq([contact.id])
      end
    end

    it 'finds a number stored without the mobile ninth digit' do
      old_style = create(:contact, account: account, name: 'Antigo', phone_number: '+551187654322')

      get "#{contacts_url}/search", headers: headers, params: { q: '(11) 98765-4322' }

      expect(response_body['payload'].pluck('id')).to eq([old_style.id])
    end
  end
end
