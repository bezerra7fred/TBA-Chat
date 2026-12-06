require 'rails_helper'

RSpec.describe Notebook, type: :model do
  let(:user) { create(:user) }

  it 'is valid with a user' do
    expect(described_class.new(user: user)).to be_valid
  end

  it 'allows only one notebook per user' do
    create(:notebook, user: user)

    expect(build(:notebook, user: user)).not_to be_valid
  end

  it 'destroys its tabs together with the notebook' do
    notebook = create(:notebook, user: user)
    create(:notebook_tab, notebook: notebook)

    expect { notebook.destroy! }.to change(NotebookTab, :count).by(-1)
  end

  it 'rejects an active tab that belongs to another notebook' do
    create(:notebook, user: user)
    foreign_tab = create(:notebook_tab)

    expect(build(:notebook, user: create(:user), active_tab: foreign_tab)).not_to be_valid
  end

  it 'accepts an active tab from its own notebook' do
    notebook = create(:notebook, user: user)
    tab = create(:notebook_tab, notebook: notebook)

    notebook.active_tab = tab

    expect(notebook).to be_valid
  end

  it 'is backed by an applied migration with the isolation index' do
    connection = ActiveRecord::Base.connection

    expect(connection.table_exists?(:notebooks)).to be(true)
    expect(connection.table_exists?(:notebook_tabs)).to be(true)
    expect(connection.index_exists?(:notebooks, :user_id, unique: true)).to be(true)
    expect(connection.index_exists?(:notebook_tabs, [:notebook_id, :position])).to be(true)
  end
end
