require 'rails_helper'
require Rails.root.join('db/migrate/20261206140000_harden_notebook_tabs')
require Rails.root.join('db/migrate/20261206150000_migrate_agent_notepads_to_notebooks')

RSpec.describe 'Notebook migrations', type: :model do
  describe MigrateAgentNotepadsToNotebooks do
    let(:account) { create(:account) }
    let(:user) { create(:user, account: account) }
    let(:migration) { described_class.new }

    before do
      user.update!(ui_settings: { 'locale' => 'pt_BR' })
    end

    it 'copies a legacy agent notepad into a new notebook tab' do
      legacy = create(:agent_notepad, user: user, account: account, content: 'Rascunho antigo')

      migration.up

      notebook = Notebook.find_by!(user: user)
      tab = notebook.tabs.find_by!(legacy_agent_notepad_id: legacy.id)
      expect(tab.title).to eq('Notas anteriores')
      expect(tab.content).to eq('Rascunho antigo')
      expect(notebook.active_tab_id).to eq(tab.id)
      expect(AgentNotepad.find(legacy.id).content).to eq('Rascunho antigo')
    end

    it 'does not duplicate the copy when run twice' do
      create(:agent_notepad, user: user, account: account, content: 'Rodar duas vezes')

      migration.up

      expect { described_class.new.up }.not_to change(NotebookTab, :count)
      expect(Notebook.find_by!(user: user).tabs.count).to eq(1)
    end

    it 'appends to an existing notebook without replacing its tabs' do
      notebook = Notebook.for(user)
      existing = create(:notebook_tab, notebook: notebook, title: 'Já existia', position: 0)
      create(:agent_notepad, user: user, account: account, content: 'Nota migrada')

      migration.up

      expect(notebook.reload.tabs.count).to eq(2)
      expect(notebook.tabs.first.id).to eq(existing.id)
    end

    it 'does nothing when the legacy table is unavailable' do
      create(:agent_notepad, user: user, account: account)
      allow(migration).to receive(:legacy_table_ready?).and_return(false)

      expect { migration.up }.not_to change(NotebookTab, :count)
    end

    it 'clears the active tab of a migrated legacy copy on rollback' do
      legacy = create(:agent_notepad, user: user, account: account, content: 'Voltar atrás')

      migration.up
      notebook = Notebook.find_by!(user: user)
      copied_tab = notebook.tabs.find_by!(legacy_agent_notepad_id: legacy.id)
      expect(notebook.active_tab_id).to eq(copied_tab.id)

      migration.send(:clear_legacy_active_tabs)

      expect(notebook.reload.active_tab_id).to be_nil
      expect(AgentNotepad.exists?(legacy.id)).to be(true)
      expect(NotebookTab.where(legacy_agent_notepad_id: legacy.id).count).to eq(1)
    end
  end

  describe HardenNotebookTabs do
    it 'keeps the position unique and capped in the database' do
      connection = ActiveRecord::Base.connection

      expect(connection.index_exists?(:notebook_tabs, [:notebook_id, :position], unique: true)).to be(true)
      expect(
        connection.check_constraint_exists?(:notebook_tabs, name: 'notebook_tabs_position_within_limit')
      ).to be(true)
    end
  end
end
