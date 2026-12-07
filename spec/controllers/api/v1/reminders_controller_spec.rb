require 'rails_helper'

RSpec.describe 'Reminders API', type: :request do
  let!(:account) { create(:account) }
  let!(:user) { create(:user, account: account, role: :agent) }
  let!(:other_user) { create(:user, account: account, role: :agent) }
  let(:headers) { user.create_new_auth_token }

  def parsed_body
    JSON.parse(response.body, symbolize_names: true)
  end

  describe 'GET /api/v1/reminders' do
    it 'requires authentication' do
      get '/api/v1/reminders', as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'lists only the reminders of the signed-in user, by date and time' do
      later = create(:reminder, user: user, remind_at: Time.utc(2026, 12, 9, 15, 0), message: 'Depois')
      sooner = create(:reminder, user: user, remind_at: Time.utc(2026, 12, 8, 12, 30), message: 'Antes')
      create(:reminder, user: other_user, message: 'Segredo de outra pessoa')

      get '/api/v1/reminders', headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(parsed_body[:reminders].pluck(:id)).to eq([sooner.id, later.id])
      expect(parsed_body[:reminders].first).to include(
        message: 'Antes', remind_at: '2026-12-08T12:30:00Z', remind_enabled: true, status: 'pending'
      )
      expect(parsed_body[:max_message_length]).to eq(Reminder::MAX_MESSAGE_LENGTH)
      expect(response.body).not_to include('Segredo de outra pessoa')
    end
  end

  describe 'POST /api/v1/reminders' do
    it 'creates a reminder for the signed-in user and stores the time in UTC' do
      post '/api/v1/reminders',
           params: { reminder: { message: 'Reunião', remind_at: '2026-12-08T09:00:00-03:00', remind_enabled: true } },
           headers: headers, as: :json

      expect(response).to have_http_status(:created)
      expect(parsed_body[:remind_at]).to eq('2026-12-08T12:00:00Z')
      expect(user.reminders.sole.message).to eq('Reunião')
    end

    it 'ignores a user id sent by the client' do
      post '/api/v1/reminders',
           params: { reminder: { message: 'Minha', remind_at: 1.hour.from_now.iso8601, user_id: other_user.id } },
           headers: headers, as: :json

      expect(response).to have_http_status(:created)
      expect(other_user.reminders).to be_empty
      expect(user.reminders.count).to eq(1)
    end

    it 'refuses an empty message, a message over 500 characters and a missing time' do
      [{ message: '', remind_at: 1.hour.from_now.iso8601 },
       { message: 'a' * 501, remind_at: 1.hour.from_now.iso8601 },
       { message: 'Sem hora', remind_at: '' }].each do |attributes|
        post '/api/v1/reminders', params: { reminder: attributes }, headers: headers, as: :json

        expect(response).to have_http_status(:unprocessable_entity)
      end
      expect(user.reminders).to be_empty
    end

    it 'returns the message exactly as typed, as JSON text' do
      post '/api/v1/reminders',
           params: { reminder: { message: 'ligar <cliente> amanhã', remind_at: 1.hour.from_now.iso8601 } },
           headers: headers, as: :json

      expect(response).to have_http_status(:created)
      expect(parsed_body[:message]).to eq('ligar <cliente> amanhã')
      expect(user.reminders.sole.message).to eq('ligar <cliente> amanhã')
    end
  end

  describe 'changing a reminder' do
    let!(:reminder) { create(:reminder, user: user) }
    let!(:foreign) { create(:reminder, user: other_user, message: 'Alheio') }

    it 'updates the message, time and alert' do
      patch "/api/v1/reminders/#{reminder.id}",
            params: { reminder: { message: 'Novo texto', remind_at: '2026-12-10T18:00:00Z', remind_enabled: false } },
            headers: headers, as: :json

      expect(response).to have_http_status(:success)
      expect(reminder.reload).to have_attributes(message: 'Novo texto', remind_enabled: false)
      expect(reminder.remind_at).to eq(Time.utc(2026, 12, 10, 18, 0))
    end

    it 'completes and reopens' do
      post "/api/v1/reminders/#{reminder.id}/complete", headers: headers, as: :json
      expect(parsed_body[:status]).to eq('done')
      expect(reminder.reload).to be_done

      post "/api/v1/reminders/#{reminder.id}/reopen", headers: headers, as: :json
      expect(parsed_body[:status]).to eq('pending')
      expect(reminder.reload).to be_pending
    end

    it 'accepts the status from the form and refuses an unknown one' do
      patch "/api/v1/reminders/#{reminder.id}", params: { reminder: { status: 'done' } }, headers: headers, as: :json
      expect(reminder.reload).to be_done

      patch "/api/v1/reminders/#{reminder.id}", params: { reminder: { status: 'lost' } }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(reminder.reload).to be_done
    end

    it 'deletes a reminder' do
      delete "/api/v1/reminders/#{reminder.id}", headers: headers, as: :json

      expect(response).to have_http_status(:no_content)
      expect(Reminder.exists?(reminder.id)).to be(false)
    end

    it 'answers 404 for every action on a reminder of another user and leaves it untouched' do
      patch "/api/v1/reminders/#{foreign.id}", params: { reminder: { message: 'Invadido' } }, headers: headers, as: :json
      expect(response).to have_http_status(:not_found)

      post "/api/v1/reminders/#{foreign.id}/complete", headers: headers, as: :json
      expect(response).to have_http_status(:not_found)

      post "/api/v1/reminders/#{foreign.id}/reopen", headers: headers, as: :json
      expect(response).to have_http_status(:not_found)

      delete "/api/v1/reminders/#{foreign.id}", headers: headers, as: :json
      expect(response).to have_http_status(:not_found)

      expect(foreign.reload).to have_attributes(message: 'Alheio', status: 'pending')
    end
  end
end
