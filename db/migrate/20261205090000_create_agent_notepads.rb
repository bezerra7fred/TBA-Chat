class CreateAgentNotepads < ActiveRecord::Migration[7.1]
  def change
    create_table :agent_notepads do |t|
      t.bigint :account_id, null: false
      t.bigint :user_id, null: false
      t.text :content, null: false, default: ''
      t.timestamps
    end

    # One private notepad per agent per account. The unique index is the guard
    # against a second device creating a parallel row.
    add_index :agent_notepads, [:account_id, :user_id], unique: true
    add_index :agent_notepads, :user_id
    # Deleting the account or the agent removes the private scratchpad instead
    # of leaving an orphan row or blocking the deletion.
    add_foreign_key :agent_notepads, :accounts, on_delete: :cascade
    add_foreign_key :agent_notepads, :users, on_delete: :cascade
  end
end
