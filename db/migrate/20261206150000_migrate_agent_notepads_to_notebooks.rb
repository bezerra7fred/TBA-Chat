# Copies the old per-account agent scratchpad into the user's global notebook.
# The agent_notepads table is never dropped, so a rollback keeps the source
# data; the legacy_agent_notepad_id marker makes the copy idempotent.
class MigrateAgentNotepadsToNotebooks < ActiveRecord::Migration[7.1]
  MAX_TABS = 20
  LEGACY_INDEX = 'index_notebook_tabs_on_legacy_agent_notepad_id'.freeze
  BATCH_SIZE = 500

  def up
    add_legacy_marker
    return unless legacy_table_ready?

    each_legacy_notepad do |legacy_id, user_id, content|
      next if content.blank?
      next if legacy_copy_exists?(legacy_id)

      notebook_id = notebook_id_for(user_id)
      next if notebook_id.blank?

      tab_id = insert_tab(notebook_id, legacy_id, user_id, content)
      assign_active_tab(notebook_id, tab_id) if tab_id.present?
    end
  end

  def down
    return unless column_exists?(:notebook_tabs, :legacy_agent_notepad_id)

    clear_legacy_active_tabs
    execute 'DELETE FROM notebook_tabs WHERE legacy_agent_notepad_id IS NOT NULL'
    remove_index :notebook_tabs, name: LEGACY_INDEX if index_exists?(:notebook_tabs, :legacy_agent_notepad_id,
                                                                     name: LEGACY_INDEX)
    remove_column :notebook_tabs, :legacy_agent_notepad_id
  end

  private

  def clear_legacy_active_tabs
    execute <<~SQL.squish
      UPDATE notebooks
      SET active_tab_id = NULL
      WHERE active_tab_id IN (
        SELECT id FROM notebook_tabs WHERE legacy_agent_notepad_id IS NOT NULL
      )
    SQL
  end

  def add_legacy_marker
    return unless table_exists?(:notebook_tabs)

    add_column :notebook_tabs, :legacy_agent_notepad_id, :bigint unless column_exists?(
      :notebook_tabs, :legacy_agent_notepad_id
    )
    return if index_exists?(
      :notebook_tabs, :legacy_agent_notepad_id, unique: true, name: LEGACY_INDEX
    )

    add_index :notebook_tabs, :legacy_agent_notepad_id,
              unique: true, name: LEGACY_INDEX
  end

  def legacy_table_ready?
    table_exists?(:agent_notepads) &&
      column_exists?(:agent_notepads, :user_id) &&
      column_exists?(:agent_notepads, :content)
  end

  def each_legacy_notepad
    last_id = 0
    loop do
      rows = select_rows(
        "SELECT id, user_id, content FROM agent_notepads WHERE id > #{quote(last_id)} " \
        "ORDER BY id LIMIT #{BATCH_SIZE}"
      )
      break if rows.empty?

      rows.each { |row| yield(*row) }
      last_id = rows.last.first
    end
  end

  def legacy_copy_exists?(legacy_id)
    select_value(
      "SELECT 1 FROM notebook_tabs WHERE legacy_agent_notepad_id = #{quote(legacy_id)} LIMIT 1"
    ).present?
  end

  def notebook_id_for(user_id)
    existing = select_value("SELECT id FROM notebooks WHERE user_id = #{quote(user_id)} LIMIT 1")
    return existing if existing.present?

    execute <<~SQL.squish
      INSERT INTO notebooks (user_id, created_at, updated_at)
      VALUES (#{quote(user_id)}, NOW(), NOW())
      ON CONFLICT (user_id) DO NOTHING
    SQL
    select_value("SELECT id FROM notebooks WHERE user_id = #{quote(user_id)} LIMIT 1")
  end

  def insert_tab(notebook_id, legacy_id, user_id, content)
    position = select_value(
      "SELECT COALESCE(MAX(position), -1) + 1 FROM notebook_tabs WHERE notebook_id = #{quote(notebook_id)}"
    ).to_i
    if position >= MAX_TABS
      say "Skipping agent_notepad #{legacy_id}: the notebook already reached #{MAX_TABS} tabs"
      return nil
    end

    tab_id = select_value(<<~SQL.squish)
      INSERT INTO notebook_tabs
        (notebook_id, title, content, position, legacy_agent_notepad_id, created_at, updated_at)
      VALUES
        (#{quote(notebook_id)}, #{quote(title_for(user_id))}, #{quote(content)},
         #{quote(position)}, #{quote(legacy_id)}, NOW(), NOW())
      ON CONFLICT (legacy_agent_notepad_id) DO NOTHING
      RETURNING id
    SQL
    tab_id || select_value(
      "SELECT id FROM notebook_tabs WHERE legacy_agent_notepad_id = #{quote(legacy_id)} LIMIT 1"
    )
  end

  def assign_active_tab(notebook_id, tab_id)
    execute <<~SQL.squish
      UPDATE notebooks
      SET active_tab_id = #{quote(tab_id)}
      WHERE id = #{quote(notebook_id)} AND active_tab_id IS NULL
    SQL
  end

  def title_for(user_id)
    locale = if table_exists?(:users) && column_exists?(:users, :ui_settings)
               select_value("SELECT ui_settings->>'locale' FROM users WHERE id = #{quote(user_id)}")
             end
    locale.to_s.start_with?('pt') ? 'Notas anteriores' : 'Previous notes'
  end
end
