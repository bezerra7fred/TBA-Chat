FactoryBot.define do
  factory :personal_teams_connection do
    user
    sequence(:email) { |n| "teams#{n}@example.test" }
    sequence(:ms_user_id) { |n| format('00000000-0000-0000-0000-%012d', n) }
    sequence(:access_token) { |n| "teams-access-token-#{n}" }
    sequence(:refresh_token) { |n| "teams-refresh-token-#{n}" }
    access_token_expires_at { 1.hour.from_now }
    status { :connected }
  end

  factory :teams_chat do
    user
    sequence(:graph_id) { |n| "19:chat#{n}@thread.v2" }
    chat_type { 'oneOnOne' }
    member_list { [{ 'id' => 'other-user', 'name' => 'Pessoa Teste' }] }
    last_message_preview { 'Prévia' }
    last_message_at { 1.minute.ago }
  end

  factory :teams_outgoing_message do
    user
    teams_chat { association :teams_chat, user: user }
    client_ref { SecureRandom.uuid }
    content_digest { TeamsOutgoingMessage.digest('Olá') }
    status { :pending }
  end
end
