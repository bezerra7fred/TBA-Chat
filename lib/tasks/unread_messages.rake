namespace :unread_messages do
  desc 'Rebuild the unread message counters for one account (temporary namespace + atomic rename)'
  task :rebuild, [:account_id] => :environment do |_task, args|
    account = Account.find(args.fetch(:account_id))
    token = Conversations::UnreadCounts::MessageBuilder.new(account).build!
    detector = Conversations::UnreadCounts::MessageDetector.new(account).perform

    puts JSON.generate(
      result: token.present? ? 'rebuilt' : 'locked',
      account_id: account.id,
      detector: detector
    )
  end

  desc 'Compare unread message counters with Postgres for one account'
  task :detect, [:account_id] => :environment do |_task, args|
    account = Account.find(args.fetch(:account_id))
    result = Conversations::UnreadCounts::MessageDetector.new(account).perform

    puts JSON.generate(account_id: account.id, detector: result)
    exit(1) unless result[:ok]
  end
end
