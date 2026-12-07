FactoryBot.define do
  factory :reminder do
    user
    message { 'Ligar para o fornecedor' }
    remind_at { 1.hour.from_now }
  end
end
