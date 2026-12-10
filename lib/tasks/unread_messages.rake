# rubocop:disable Metrics/BlockLength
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

  desc 'Enable the unread message badges after two consecutive green detections'
  task :activate, [:account_id] => :environment do |_task, args|
    account = Account.find(args.fetch(:account_id))
    required = Conversations::UnreadCounts::MessageDetector::GREEN_READINGS_TO_ENABLE
    streak = Conversations::UnreadCounts::MessageCountStore.green_streak(account.id)

    if streak < required
      abort JSON.generate(
        account_id: account.id,
        activated: false,
        green_streak: streak,
        required: required,
        next_step: 'run unread_messages:detect again before activating'
      )
    end

    account.enable_features!(:unread_message_badges)
    # The snapshot was frozen while the flag was off, so refresh it right away; the build
    # lock prevents a duplicate when one is already running, and READY keeps the sidebar
    # on the last valid snapshot until the new one is renamed in.
    Conversations::UnreadCounts::MessageBuildJob.perform_later(account.id, refresh: true)

    # The filtered snapshots were built while message counts were off. Expire
    # them in the same activation so the next fetch rebuilds folders, mentions,
    # participating and unattended in messages instead of waiting for the TTL.
    filtered_invalidator = Conversations::UnreadCounts::FilteredCountInvalidator.new(account)
    filtered_invalidator.conversation_changed!
    filtered_invalidator.users_visibility_changed!(user_ids: account.users.ids)

    puts JSON.generate(account_id: account.id, activated: true, green_streak: streak, refresh_build: 'enqueued')
  end

  desc 'Disable the unread message badges (rollback: flag off, no migration)'
  task :deactivate, [:account_id] => :environment do |_task, args|
    account = Account.find(args.fetch(:account_id))
    account.disable_features!(:unread_message_badges)
    puts JSON.generate(account_id: account.id, activated: false)
  end
end
# rubocop:enable Metrics/BlockLength
