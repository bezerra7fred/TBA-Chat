class AddGraphFieldsToPersonalOutlookConnections < ActiveRecord::Migration[8.1]
  def change
    change_table :personal_outlook_connections, bulk: true do |t|
      t.text :access_token
      t.datetime :access_token_expires_at
      t.string :scope
      t.integer :status, null: false, default: 0
      t.string :tenant_id
      t.datetime :last_sync_at
      t.string :last_error_code
      t.datetime :last_error_at
    end

    # The Graph flow keeps its own access-token expiry; the IMAP-era column stays for rollback.
    change_column_null :personal_outlook_connections, :expires_at, true
    add_index :personal_outlook_connections, [:status, :last_sync_at]
  end
end
