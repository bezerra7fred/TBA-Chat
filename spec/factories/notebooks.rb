FactoryBot.define do
  factory :notebook do
    user
  end

  factory :notebook_tab do
    notebook
    title { 'Nota' }
    content { 'Conteúdo' }
    # A global sequence passes the 0..19 cap once enough tabs exist across the
    # suite, so take the notebook's first free slot instead.
    position { notebook&.persisted? ? notebook.available_position.to_i : 0 }
  end
end
