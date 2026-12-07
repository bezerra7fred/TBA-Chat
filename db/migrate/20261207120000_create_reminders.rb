class CreateReminders < ActiveRecord::Migration[7.1]
  def change
    # Personal reminders of a user. Like the notebook they belong to the user
    # only: no account, inbox or contact.
    create_table :reminders do |t|
      t.bigint :user_id, null: false
      t.text :message, null: false
      t.datetime :remind_at, null: false
      t.integer :status, null: false, default: 0
      t.boolean :remind_enabled, null: false, default: true
      t.timestamps

      t.check_constraint 'char_length(message) BETWEEN 1 AND 500', name: 'reminders_message_length'
    end

    add_index :reminders, [:user_id, :remind_at]
    add_foreign_key :reminders, :users, on_delete: :cascade
  end
end
