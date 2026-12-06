FactoryBot.define do
  factory :notebook do
    user
  end

  factory :notebook_tab do
    notebook
    title { 'Nota' }
    content { 'Conteúdo' }
    sequence(:position) { |n| n }
  end
end
