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

  describe 'screen lock password' do
    let(:notebook) { create(:notebook, user: user) }

    it 'is unlocked and accepts no password while none is set' do
      expect(notebook).not_to be_locked
      expect(notebook.unlocked_by?(nil)).to be(true)
      expect(notebook.password_matches?('segredo')).to be(false)
    end

    it 'stores only a BCrypt digest and checks the password' do
      notebook.change_password!('segredo1')

      expect(notebook.reload).to be_locked
      expect(notebook.lock_digest).not_to include('segredo1')
      expect(notebook.lock_digest).to start_with('$2')
      expect(notebook.password_matches?('segredo1')).to be(true)
      expect(notebook.password_matches?('errada')).to be(false)
      expect(notebook.password_matches?(nil)).to be(false)
    end

    it 'refuses a password that is too short or too long' do
      expect { notebook.change_password!('abc') }.to raise_error(ActiveRecord::RecordInvalid)
      expect { notebook.change_password!('a' * 73) }.to raise_error(ActiveRecord::RecordInvalid)
      expect(notebook.reload).not_to be_locked
    end

    it 'unlocks with a token for this user and password only, for one hour' do
      notebook.change_password!('segredo1')
      token = notebook.unlock_token
      other = create(:notebook)
      other.change_password!('segredo1')

      expect(notebook.unlocked_by?(token)).to be(true)
      expect(notebook.unlocked_by?(nil)).to be(false)
      expect(notebook.unlocked_by?('forjado')).to be(false)
      expect(other.unlocked_by?(token)).to be(false)

      travel_to(61.minutes.from_now) { expect(notebook.unlocked_by?(token)).to be(false) }
    end

    it 'voids older tokens when the password changes and unlocks when it is removed' do
      notebook.change_password!('segredo1')
      token = notebook.unlock_token
      notebook.change_password!('segredo2')

      expect(notebook.unlocked_by?(token)).to be(false)

      notebook.remove_password!
      expect(notebook.reload).not_to be_locked
      expect(notebook.unlocked_by?(nil)).to be(true)
    end
  end
end
