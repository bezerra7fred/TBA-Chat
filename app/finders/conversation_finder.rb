class ConversationFinder
  attr_reader :current_user, :current_account, :params

  DEFAULT_STATUS = 'open'.freeze
  # assumptions
  # inbox_id if not given, take from all conversations, else specific to inbox
  # assignee_type if not given, take 'all'
  # conversation_status if not given, take 'open'

  # response of this class will be of type
  # {conversations: [array of conversations], count: {open: count, resolved: count}}

  # params
  # assignee_type, inbox_id, :status

  def initialize(current_user, params)
    @current_user = current_user
    @current_account = current_user.account
    @is_admin = current_account.account_users.find_by(user_id: current_user.id)&.administrator?
    @params = params
  end

  def perform
    set_up

    mine_count, unassigned_count, assigned_count, all_count, groups_count = set_count_for_all_conversations

    filter_by_assignee_type

    {
      conversations: conversations,
      count: {
        mine_count: mine_count,
        assigned_count: assigned_count,
        unassigned_count: unassigned_count,
        all_count: all_count,
        groups_count: groups_count
      }
    }
  end

  def perform_meta_only
    set_up

    mine_count, unassigned_count, assigned_count, all_count, groups_count = set_count_for_all_conversations

    {
      count: {
        mine_count: mine_count,
        assigned_count: assigned_count,
        unassigned_count: unassigned_count,
        all_count: all_count,
        groups_count: groups_count
      }
    }
  end

  private

  def set_up
    set_inboxes
    set_team
    set_assignee_type

    find_all_conversations
    filter_by_status unless params[:q]
    filter_by_team
    filter_by_labels
    filter_by_query
    filter_by_source_id
    # Tab counters describe the whole filtered view, independent of the
    # conversation_type used for the current list page.
    @tab_scope = @conversations
    filter_by_conversation_type if params[:conversation_type]
    # direct/group only split the list page; tab counters stay account-wide.
    # mention/participating/unattended are their own views, so the counters
    # follow the filtered set.
    @count_scope = %w[direct group].include?(params[:conversation_type]) ? @tab_scope : @conversations
  end

  def set_inboxes
    @inbox_ids = if params[:inbox_id]
                   @current_user.assigned_inboxes.where(id: params[:inbox_id])
                 else
                   @current_user.assigned_inboxes.pluck(:id)
                 end
  end

  def set_assignee_type
    @assignee_type = params[:assignee_type]
  end

  def set_team
    @team = current_account.teams.find(params[:team_id]) if params[:team_id]
  end

  def find_conversation_by_inbox
    @conversations = current_account.conversations

    return unless params[:inbox_id]

    @conversations = @conversations.where(inbox_id: @inbox_ids)
  end

  def find_all_conversations
    find_conversation_by_inbox
    # Apply permission-based filtering
    @conversations = Conversations::PermissionFilterService.new(
      @conversations,
      current_user,
      current_account
    ).perform
    @conversations
  end

  def filter_by_assignee_type
    case @assignee_type
    when 'me'
      @conversations = direct_conversations.assigned_to(current_user)
    when 'unassigned'
      # Unassigned groups sit next to unassigned direct chats; Mine and All
      # never show a group.
      @conversations = @conversations.unassigned
    when 'assigned'
      @conversations = direct_conversations.assigned
    end
    @conversations
  end

  def filter_by_conversation_type
    case @params[:conversation_type]
    when 'mention'
      conversation_ids = current_account.mentions.where(user: current_user).pluck(:conversation_id)
      @conversations = @conversations.where(id: conversation_ids)
    when 'participating'
      participant_conversation_ids = ConversationParticipant.where(account_id: current_account.id, user_id: current_user.id).select(:conversation_id)
      @conversations = @conversations.where(id: participant_conversation_ids)
    when 'unattended'
      @conversations = @conversations.unattended
    when 'group'
      @conversations = @conversations.where(contact_id: group_contact_ids)
    when 'direct'
      @conversations = direct_conversations
    end
    @conversations
  end

  # A group JID can live on the contact identifier or on the contact inbox
  # source_id, depending on the channel payload.
  def group_contact_ids
    contact_ids = Contact.where(account_id: current_account.id)
                         .where('identifier ILIKE ?', "%#{Conversation::GROUP_IDENTIFIER_SUFFIX}")
                         .select(:id)
    inbox_contact_ids = ContactInbox.where(contact_id: Contact.where(account_id: current_account.id).select(:id))
                                    .where('source_id ILIKE ?', "%#{Conversation::GROUP_IDENTIFIER_SUFFIX}")
                                    .select(:contact_id)
    Contact.where(id: contact_ids).or(Contact.where(id: inbox_contact_ids)).select(:id)
  end

  def direct_conversations
    @conversations.where.not(contact_id: group_contact_ids)
  end

  def filter_by_query
    return unless params[:q]

    allowed_message_types = [Message.message_types[:incoming], Message.message_types[:outgoing]]
    @conversations = conversations.joins(:messages).where('messages.content ILIKE :search', search: "%#{params[:q]}%")
                                  .where(messages: { message_type: allowed_message_types }).includes(:messages)
                                  .where('messages.content ILIKE :search', search: "%#{params[:q]}%")
                                  .where(messages: { message_type: allowed_message_types })
  end

  def filter_by_status
    return if params[:status] == 'all'

    @conversations = @conversations.where(status: params[:status] || DEFAULT_STATUS)
  end

  def filter_by_team
    return unless @team

    @conversations = @conversations.where(team: @team)
  end

  def filter_by_labels
    return unless params[:labels]

    @conversations = @conversations.tagged_with(params[:labels], any: true)
  end

  def filter_by_source_id
    return unless params[:source_id]

    @conversations = @conversations.joins(:contact_inbox)
    @conversations = @conversations.where(contact_inboxes: { source_id: params[:source_id] })
  end

  def set_count_for_all_conversations
    scope = @count_scope || @tab_scope || @conversations
    return legacy_count_for_all_conversations(scope) if scope.limit_value || scope.offset_value || scope.eager_loading?

    group_condition = "conversations.contact_id IN (#{group_contact_ids.to_sql})"
    counts = scope.unscope(:order).pick(
      Arel.sql("COUNT(*) FILTER (WHERE assignee_id = #{current_user.id} AND NOT (#{group_condition}))"),
      Arel.sql('COUNT(*) FILTER (WHERE assignee_id IS NULL AND assignee_agent_bot_id IS NULL)'),
      Arel.sql("COUNT(*) FILTER (WHERE (assignee_id IS NOT NULL OR assignee_agent_bot_id IS NOT NULL) AND NOT (#{group_condition}))"),
      Arel.sql("COUNT(*) FILTER (WHERE NOT (#{group_condition}))"),
      Arel.sql("COUNT(*) FILTER (WHERE #{group_condition})")
    )
    counts || [0, 0, 0, 0, 0]
  end

  def legacy_count_for_all_conversations(scope)
    direct = scope.where.not(contact_id: group_contact_ids)
    [
      direct.assigned_to(current_user).count,
      scope.unassigned.count,
      direct.where('assignee_id IS NOT NULL OR assignee_agent_bot_id IS NOT NULL').count,
      direct.count,
      scope.where(contact_id: group_contact_ids).count
    ]
  end

  def current_page
    params[:page] || 1
  end

  def conversations_base_query
    @conversations.includes(
      :taggings, :team, :contact_inbox, { assignee: { avatar_attachment: [:blob] } }, { contact: { avatar_attachment: [:blob] } }
    ).preload(inbox: :channel, ai_assignee: { avatar_attachment: [:blob] })
  end

  def conversations
    @conversations = conversations_base_query
    @conversations = Conversations::SortService.apply(@conversations, params[:sort_by])

    if params[:updated_within].present?
      @conversations.where('conversations.updated_at > ?', Time.zone.now - params[:updated_within].to_i.seconds)
    else
      @conversations.page(current_page).per(ENV.fetch('CONVERSATION_RESULTS_PER_PAGE', '25').to_i)
    end
  end
end
ConversationFinder.prepend_mod_with('ConversationFinder')
