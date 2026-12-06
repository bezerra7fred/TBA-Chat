# Closing a notebook tab now archives the note instead of deleting it. Archived
# notes keep their last position (still inside the 0..19 CHECK), so only open
# tabs need a unique position. Every existing row is open, so the new partial
# index holds for them and is created before the full index is dropped: open
# positions are never left without a uniqueness guarantee.
class AddClosedAtToNotebookTabs < ActiveRecord::Migration[7.1]
  FULL_POSITION_INDEX = 'index_notebook_tabs_on_notebook_id_and_position'.freeze
  OPEN_POSITION_INDEX = 'index_notebook_tabs_on_open_position'.freeze
  CLOSED_AT_INDEX = 'index_notebook_tabs_on_notebook_id_and_closed_at'.freeze

  def up
    return unless table_exists?(:notebook_tabs)

    add_column :notebook_tabs, :closed_at, :datetime unless column_exists?(:notebook_tabs, :closed_at)
    add_index :notebook_tabs, [:notebook_id, :closed_at], name: CLOSED_AT_INDEX unless index_name_exists?(:notebook_tabs, CLOSED_AT_INDEX)
    unless index_name_exists?(:notebook_tabs, OPEN_POSITION_INDEX)
      add_index :notebook_tabs, [:notebook_id, :position],
                unique: true, where: 'closed_at IS NULL', name: OPEN_POSITION_INDEX
    end
    remove_index :notebook_tabs, name: FULL_POSITION_INDEX if index_name_exists?(:notebook_tabs, FULL_POSITION_INDEX)
  end

  # ROLLBACK WARNING. An image-only rollback to 923ebc88 keeps this schema and
  # boots, but it is NOT behaviour-compatible once any note is archived: the
  # old code ignores closed_at, so it shows every archived note as an open tab,
  # counts them toward the 20-tab limit (users can be blocked from creating
  # tabs) and its close button deletes the note again. Before such a rollback,
  # reopen or export the archived notes, or accept those effects explicitly.
  #
  # This down refuses to run while archived notes exist: dropping closed_at
  # would turn them into open tabs that collide on position, and it cannot
  # pick which note loses its place.
  def down
    return unless table_exists?(:notebook_tabs)

    refuse_rollback_with_archived_notes
    restore_full_position_index
    remove_index :notebook_tabs, name: CLOSED_AT_INDEX if index_name_exists?(:notebook_tabs, CLOSED_AT_INDEX)
    remove_column :notebook_tabs, :closed_at if column_exists?(:notebook_tabs, :closed_at)
  end

  private

  def refuse_rollback_with_archived_notes
    return unless column_exists?(:notebook_tabs, :closed_at)
    return unless select_value('SELECT 1 FROM notebook_tabs WHERE closed_at IS NOT NULL LIMIT 1')

    raise ActiveRecord::IrreversibleMigration,
          'Archived notebook notes exist; keep this migration or reopen/remove them before rolling back.'
  end

  def restore_full_position_index
    unless index_name_exists?(:notebook_tabs, FULL_POSITION_INDEX)
      add_index :notebook_tabs, [:notebook_id, :position], unique: true, name: FULL_POSITION_INDEX
    end
    remove_index :notebook_tabs, name: OPEN_POSITION_INDEX if index_name_exists?(:notebook_tabs, OPEN_POSITION_INDEX)
  end
end
