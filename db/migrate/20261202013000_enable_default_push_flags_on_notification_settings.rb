class EnableDefaultPushFlagsOnNotificationSettings < ActiveRecord::Migration[8.1]
  def up
    changes = NotificationSettings::EnableDefaultPushFlags.new.perform
    say "notification_settings updated: #{changes.size} row(s)"
    changes.each do |row|
      say "notification_setting id=#{row[:id]} user_id=#{row[:user_id]} account_id=#{row[:account_id]} " \
          "push_flags #{row[:previous_flags]} -> #{row[:current_flags]}"
    end
  end

  def down
    # Flags are only added. A rollback restores the pre-deploy dump.
    raise ActiveRecord::IrreversibleMigration
  end
end
