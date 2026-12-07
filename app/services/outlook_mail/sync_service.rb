# Incremental sync of the listing cache through Graph delta queries, one folder at
# a time. Stores only listing fields (never the body) and refreshes unread counters.
class OutlookMail::SyncService
  MAX_PAGES = 10
  PAGE_SIZE = 50
  INITIAL_WINDOW = 30.days
  SELECT = %w[id subject from toRecipients receivedDateTime isRead hasAttachments bodyPreview].join(',')

  Result = Struct.new(:upserted, :removed, :pages, keyword_init: true)

  def initialize(connection)
    @connection = connection
    @user = connection.user
    @graph = OutlookMail::GraphClient.new(connection)
    @result = Result.new(upserted: 0, removed: 0, pages: 0)
  end

  def perform
    OutlookMail::Folders::KEYS.each { |folder| sync_folder(folder) }
    refresh_unread_counts
    @connection.update!(status: :connected, last_sync_at: Time.current, last_error_code: nil, last_error_at: nil)
    @result
  end

  private

  def sync_folder(folder)
    state = @user.outlook_sync_states.find_or_create_by!(folder: folder)
    link = state.delta_link.presence
    MAX_PAGES.times do
      page = link ? @graph.get_link(link, headers: prefer_header) : @graph.get(initial_path(folder), query: initial_query, headers: prefer_header)
      @result.pages += 1
      apply(folder, page['value'] || [])
      # A nextLink saved here lets the next run resume a large initial sync.
      link = page['@odata.nextLink'] || page['@odata.deltaLink']
      state.update!(delta_link: link, last_sync_at: Time.current)
      break unless page['@odata.nextLink']
    end
  rescue OutlookMail::GraphClient::Gone
    # The delta token expired: start this folder over on the next run.
    state&.update!(delta_link: nil)
    @user.outlook_mail_items.where(folder: folder).delete_all
  end

  def apply(folder, items)
    items.each do |item|
      next unless OutlookMail::GraphClient::ID_FORMAT.match?(item['id'].to_s)

      if item.key?('@removed')
        @result.removed += @user.outlook_mail_items.where(folder: folder, graph_id: item['id']).delete_all
      else
        store_item(folder, item)
      end
    end
  end

  def store_item(folder, item)
    record = @user.outlook_mail_items.find_or_initialize_by(graph_id: item['id'])
    record.assign_attributes(listing_attributes(folder, item))
    record.received_at ||= Time.current
    return unless record.changed?

    record.save!
    @result.upserted += 1
  end

  def listing_attributes(folder, item)
    address = correspondent(folder, item)
    attributes = {
      folder: folder, subject: item['subject'].to_s.first(1000),
      from_name: address['name'].to_s.first(255), from_address: address['address'].to_s.first(320),
      preview: item['bodyPreview'].to_s.first(255),
      is_read: item['isRead'] ? true : false, has_attachments: item['hasAttachments'] ? true : false
    }
    received_at = parse_time(item['receivedDateTime'])
    received_at ? attributes.merge(received_at: received_at) : attributes
  end

  def correspondent(folder, item)
    source = OutlookMail::Folders::OUTGOING.include?(folder) ? Array(item['toRecipients']).first : item['from']
    (source || {})['emailAddress'] || {}
  end

  def refresh_unread_counts
    OutlookMail::Folders::KEYS.each do |folder|
      data = @graph.get("/me/mailFolders/#{folder}", query: { '$select' => 'unreadItemCount' })
      @user.outlook_sync_states.find_or_create_by!(folder: folder).update!(unread_count: data['unreadItemCount'].to_i)
    end
  end

  def initial_path(folder)
    "/me/mailFolders/#{folder}/messages/delta"
  end

  def initial_query
    {
      '$select' => SELECT,
      '$filter' => "receivedDateTime ge #{INITIAL_WINDOW.ago.utc.iso8601}",
      '$orderby' => 'receivedDateTime desc'
    }
  end

  def prefer_header
    { 'Prefer' => "odata.maxpagesize=#{PAGE_SIZE}" }
  end

  def parse_time(value)
    Time.zone.parse(value.to_s)
  rescue ArgumentError
    nil
  end
end
