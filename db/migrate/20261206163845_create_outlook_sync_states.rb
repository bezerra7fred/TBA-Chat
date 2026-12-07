class CreateOutlookSyncStates < ActiveRecord::Migration[8.1]
  def change
    create_table :outlook_sync_states do |t|
      t.references :user, null: false, index: false
      t.string :folder, null: false
      t.text :delta_link
      t.integer :unread_count, null: false, default: 0
      t.datetime :last_sync_at

      t.timestamps
    end

    add_index :outlook_sync_states, [:user_id, :folder], unique: true
  end
end
