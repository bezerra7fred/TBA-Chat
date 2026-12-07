FactoryBot.define do
  factory :personal_outlook_connection do
    user
    sequence(:email) { |n| "mailbox#{n}@example.test" }
    sequence(:access_token) { |n| "access-token-#{n}" }
    sequence(:refresh_token) { |n| "refresh-token-#{n}" }
    access_token_expires_at { 1.hour.from_now }
    status { :connected }
  end

  factory :outlook_mail_item do
    user
    sequence(:graph_id) { |n| "AAMkMessage#{n}" }
    folder { 'inbox' }
    subject { 'Assunto' }
    from_name { 'Remetente' }
    from_address { 'sender@example.test' }
    preview { 'Prévia' }
    received_at { Time.current }
  end
end
