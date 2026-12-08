class AddMovideskTicketNumberToConversations < ActiveRecord::Migration[8.1]
  def change
    add_column :conversations, :movidesk_ticket_number, :string, limit: 32
  end
end
