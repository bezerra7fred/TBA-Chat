# Refreshes the chat list of one Teams connection: one /me/chats listing with
# the last message preview expanded (no per-chat message polling), members only
# for new chats or chats whose membership changed. Stores metadata and an
# encrypted preview only. A failure leaves the local data as it was.
class MicrosoftTeams::SyncService
  MAX_CHATS = 50
  PAGE_SIZE = 50
  MAX_PAGES = 5
  PREVIEW_LENGTH = 255

  Result = Struct.new(:chats, :created, :members_fetched, keyword_init: true)

  def initialize(connection)
    @connection = connection
    @user = connection.user
    @graph = MicrosoftTeams::GraphClient.new(connection)
    @result = Result.new(chats: 0, created: 0, members_fetched: 0)
  end

  def perform
    entries = fetch_chats
    known = @user.teams_chats.index_by(&:graph_id)
    entries.each { |entry| store_chat(entry, known[entry['id']]) }
    @connection.update!(status: :connected, last_sync_at: Time.current, last_error_code: nil, last_error_at: nil)
    @result
  end

  private

  def fetch_chats
    chats = []
    page = @graph.get('/me/chats', query: { '$expand' => 'lastMessagePreview', '$top' => PAGE_SIZE,
                                            '$orderby' => 'lastMessagePreview/createdDateTime desc' })
    MAX_PAGES.times do
      chats.concat(Array(page['value']).select { |entry| TeamsChat::CHAT_TYPES.include?(entry['chatType']) })
      link = page['@odata.nextLink']
      break if chats.size >= MAX_CHATS || link.blank?

      page = @graph.get_link(link)
    end
    chats.first(MAX_CHATS)
  end

  def store_chat(entry, chat)
    chat ||= @user.teams_chats.new(graph_id: MicrosoftTeams::GraphClient.chat_id!(entry['id']))
    @result.created += 1 if chat.new_record?
    graph_updated_at = time(entry['lastUpdatedDateTime'])
    refresh_members(chat) if chat.new_record? || graph_updated_at != chat.graph_updated_at
    chat.assign_attributes(chat_type: entry['chatType'], topic: entry['topic'].presence, graph_updated_at: graph_updated_at,
                           viewpoint_read_at: time(entry.dig('viewpoint', 'lastMessageReadDateTime')))
    assign_preview(chat, entry['lastMessagePreview'])
    chat.save! if chat.changed?
    @result.chats += 1
  rescue OutlookMail::GraphClient::NotFound
    nil # the chat vanished between the listing and the members call
  end

  def refresh_members(chat)
    page = @graph.get("/me/chats/#{chat.graph_id}/members")
    chat.member_list = Array(page['value']).map { |member| { 'id' => member['userId'], 'name' => member['displayName'] } }
    @result.members_fetched += 1
  end

  def assign_preview(chat, preview)
    if preview.blank?
      chat.assign_attributes(last_message_preview: nil, last_message_at: nil, last_message_from_me: false)
      return
    end

    chat.assign_attributes(
      last_message_preview: preview_text(preview),
      last_message_at: time(preview['createdDateTime']),
      last_message_from_me: preview.dig('from', 'user', 'id').present? && preview.dig('from', 'user', 'id') == @connection.ms_user_id
    )
  end

  # Deleted and system messages show no text; the rest becomes plain text.
  def preview_text(preview)
    return if preview['isDeleted'] || preview['messageType'] != 'message'

    MicrosoftTeams::MessagePresenter.plain_text(preview.dig('body', 'content')).first(PREVIEW_LENGTH).presence
  end

  def time(value)
    value.present? ? Time.zone.parse(value.to_s) : nil
  rescue ArgumentError
    nil
  end
end
