class HardenNotebookTabs < ActiveRecord::Migration[7.1]
  def up
    return unless table_exists?(:notebook_tabs)

    normalize_positions
    enforce_unique_position
    enforce_position_cap
  end

  def down
    return unless table_exists?(:notebook_tabs)

    remove_position_cap
    restore_regular_position_index
  end

  private

  def normalize_positions
    execute <<~SQL.squish
      WITH ranked AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY notebook_id ORDER BY position, id) - 1 AS new_position
        FROM notebook_tabs
      )
      UPDATE notebook_tabs
      SET position = ranked.new_position
      FROM ranked
      WHERE notebook_tabs.id = ranked.id
        AND notebook_tabs.position <> ranked.new_position
    SQL
  end

  def enforce_unique_position
    index = position_index
    remove_index :notebook_tabs, name: index.name if index && !index.unique
    add_index :notebook_tabs, [:notebook_id, :position], unique: true unless index&.unique
  end

  def enforce_position_cap
    return if check_constraint_exists?(:notebook_tabs, name: 'notebook_tabs_position_within_limit')

    # A unique position in 0..19 caps a notebook at 20 tabs even when two
    # requests reach the database at the same time. NOT VALID skips legacy
    # rows (there should be none) but still enforces every new insert.
    add_check_constraint :notebook_tabs,
                         'position >= 0 AND position < 20',
                         name: 'notebook_tabs_position_within_limit',
                         validate: false
  end

  def remove_position_cap
    return unless check_constraint_exists?(:notebook_tabs, name: 'notebook_tabs_position_within_limit')

    remove_check_constraint :notebook_tabs, name: 'notebook_tabs_position_within_limit'
  end

  def restore_regular_position_index
    index = position_index
    return unless index&.unique

    remove_index :notebook_tabs, name: index.name
    add_index :notebook_tabs, [:notebook_id, :position]
  end

  def position_index
    connection.indexes(:notebook_tabs).find do |candidate|
      candidate.columns == %w[notebook_id position]
    end
  end
end
