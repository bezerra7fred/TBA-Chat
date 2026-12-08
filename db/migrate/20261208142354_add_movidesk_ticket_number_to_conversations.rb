class AddMovideskTicketNumberToConversations < ActiveRecord::Migration[8.1]
  disable_ddl_transaction!

  def change
    add_column :conversations, :movidesk_ticket_number, :string, limit: 32
    add_index :conversations, [:account_id, :movidesk_ticket_number], algorithm: :concurrently,
                                                                      name: 'index_conversations_on_account_and_movidesk_ticket'
  end
end
