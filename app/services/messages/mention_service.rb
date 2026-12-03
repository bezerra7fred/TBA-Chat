class Messages::MentionService
  pattr_initialize [:message!]

  def perform
    return unless valid_mention_message?(message)

    validated_mentioned_ids = filter_mentioned_ids_by_inbox
    return if validated_mentioned_ids.blank?

    Conversations::UserMentionJob.perform_later(validated_mentioned_ids, message.conversation.id, message.account.id)
    # A mention in a group message is a shout-out, not a hand-off; only notes
    # add the mentioned agent to the conversation.
    add_mentioned_users_as_participants(validated_mentioned_ids) if message.private?
    generate_notifications_for_mentions(validated_mentioned_ids)
  end

  private

  def valid_mention_message?(message)
    # A contact could type the token in a public message; only agent messages
    # (or a private note, always written by an agent) may notify.
    return false if message.sender_type == 'Contact' && !message.private?

    mentionable_conversation?(message) && message.content.present? && mentioned_ids.present?
  end

  def mentionable_conversation?(message)
    message.private? || whatsapp_group_conversation?(message)
  end

  # Same group rule the composer uses: the WhatsApp group JID ends with @g.us.
  def whatsapp_group_conversation?(message)
    conversation = message.conversation
    identifier = conversation.contact&.identifier || conversation.contact_inbox&.source_id
    identifier.to_s.downcase.end_with?('@g.us')
  end

  def mentioned_ids
    stored_ids = Array(message.content_attributes&.dig('mentioned_user_ids')).map(&:to_s)
    user_mentions = message.content.to_s.scan(%r{\(mention://user/(\d+)/(.+?)\)}).map(&:first)
    team_mentions = message.content.to_s.scan(%r{\(mention://team/(\d+)/(.+?)\)}).map(&:first)

    (stored_ids + user_mentions + expand_team_mentions_to_users(team_mentions)).uniq
  end

  def expand_team_mentions_to_users(team_ids)
    return [] if team_ids.blank?

    message.inbox.account.teams
           .joins(:team_members)
           .where(id: team_ids)
           .pluck('team_members.user_id')
           .map(&:to_s)
  end

  def valid_mentionable_user_ids
    @valid_mentionable_user_ids ||= begin
      inbox = message.inbox
      inbox.account.administrators.pluck(:id) + inbox.members.pluck(:id)
    end
  end

  def filter_mentioned_ids_by_inbox
    mentioned_ids & valid_mentionable_user_ids.map(&:to_s)
  end

  def generate_notifications_for_mentions(validated_mentioned_ids)
    validated_mentioned_ids.each do |user_id|
      next if self_mention?(user_id)

      NotificationBuilder.new(
        notification_type: 'conversation_mention',
        user: User.find(user_id),
        account: message.account,
        primary_actor: message.conversation,
        secondary_actor: message
      ).perform
    end
  end

  def self_mention?(user_id)
    message.sender_type == 'User' && user_id.to_i == message.sender_id
  end

  def add_mentioned_users_as_participants(validated_mentioned_ids)
    validated_mentioned_ids.each do |user_id|
      message.conversation.conversation_participants.find_or_create_by(user_id: user_id)
    end
  end
end
