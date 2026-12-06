class CreateNotebooks < ActiveRecord::Migration[7.1]
  def change
    create_table :notebooks do |t|
      t.bigint :user_id, null: false
      t.bigint :active_tab_id
      t.timestamps
    end

    # One notebook per user. The unique index is the guard against a second
    # device creating a parallel row.
    add_index :notebooks, :user_id, unique: true
    add_index :notebooks, :active_tab_id
    add_foreign_key :notebooks, :users, on_delete: :cascade

    create_table :notebook_tabs do |t|
      t.bigint :notebook_id, null: false
      t.string :title, null: false, default: ''
      t.text :content, null: false, default: ''
      t.integer :position, null: false, default: 0
      t.timestamps
    end

    add_index :notebook_tabs, [:notebook_id, :position]
    add_foreign_key :notebook_tabs, :notebooks, on_delete: :cascade
    # active_tab_id has no foreign key on purpose: a circular ON DELETE SET
    # NULL with notebook_tabs would fight the notebook cascade. The model
    # validates that the active tab belongs to the same notebook.
  end
end
