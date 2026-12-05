FactoryBot.define do
  factory :agent_notepad do
    account
    user
    content { 'Private reminder' }
  end
end
