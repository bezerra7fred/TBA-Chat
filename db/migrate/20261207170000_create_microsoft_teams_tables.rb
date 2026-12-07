class CreateMicrosoftTeamsTables < ActiveRecord::Migration[7.1]
  def change
    create_connections
    create_chats
    create_outgoing_messages
  end

  private

  def create_connections
    # Personal Microsoft Teams chats of one user, reached through Microsoft Graph
    # with delegated tokens of its own (separate from the Outlook mailbox). Only
    # chat metadata and an encrypted preview are stored: message bodies are read
    # live from Graph and never persisted.
    create_table :personal_teams_connections do |t|
      t.references :user, null: false, index: { unique: true }, foreign_key: { on_delete: :cascade }
      t.string :email, null: false
      t.string :ms_user_id
      t.string :tenant_id
      t.text :access_token
      t.text :refresh_token, null: false
      t.datetime :access_token_expires_at
      t.string :scope
      t.integer :status, null: false, default: 0
      t.datetime :last_sync_at
      t.string :last_error_code
      t.datetime :last_error_at

      t.timestamps
    end
    add_index :personal_teams_connections, [:status, :last_sync_at]
  end

  def create_chats
    create_table :teams_chats do |t|
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :graph_id, null: false
      t.string :chat_type, null: false
      t.text :topic
      t.text :members
      t.text :last_message_preview
      t.datetime :last_message_at
      t.boolean :last_message_from_me, null: false, default: false
      t.datetime :viewpoint_read_at
      t.datetime :local_read_at
      t.datetime :graph_updated_at

      t.timestamps
    end
    add_index :teams_chats, [:user_id, :graph_id], unique: true
    add_index :teams_chats, [:user_id, :last_message_at]
  end

  def create_outgoing_messages
    # Outcome of messages sent from TBA-Chat: a keyed digest, never the text.
    create_table :teams_outgoing_messages do |t|
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :teams_chat, null: false, foreign_key: { on_delete: :cascade }
      t.uuid :client_ref, null: false
      t.integer :status, null: false, default: 0
      t.string :graph_id
      t.string :content_digest, null: false
      t.string :error_code
      t.datetime :retry_at
      t.datetime :sent_at

      t.timestamps
    end
    add_index :teams_outgoing_messages, [:user_id, :client_ref], unique: true
  end
end
