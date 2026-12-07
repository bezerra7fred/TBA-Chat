class CreateOutlookMailItems < ActiveRecord::Migration[8.1]
  def change
    # Listing cache only: the message body is never stored, it is read live from Graph.
    create_table :outlook_mail_items do |t|
      t.references :user, null: false, index: false
      t.string :graph_id, null: false
      t.string :folder, null: false
      t.text :subject
      t.text :from_name
      t.text :from_address
      t.text :preview
      t.datetime :received_at
      t.boolean :is_read, null: false, default: false
      t.boolean :has_attachments, null: false, default: false

      t.timestamps
    end

    add_index :outlook_mail_items, [:user_id, :graph_id], unique: true
    add_index :outlook_mail_items, [:user_id, :folder, :received_at, :id], name: 'index_outlook_mail_items_on_user_folder_received'
  end
end
