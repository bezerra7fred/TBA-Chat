# Thread of one chat, read live from Graph (nothing is stored), and sending.
# Older pages use an encrypted, user- and chat-bound page token instead of the
# raw Graph link. Reading the thread never marks anything as read in Teams.
class Api::V1::MicrosoftTeams::MessagesController < Api::V1::MicrosoftTeams::BaseController
  PAGE_SIZE = 50
  PAGE_TOKEN_TTL = 10.minutes
  PAGE_TOKEN_PURPOSE = 'microsoft_teams_messages_page'.freeze
  OPEN_OUTGOING_LIMIT = 20

  rescue_from ::MicrosoftTeams::SendService::ClientRefConflict, with: :render_client_ref_conflict

  def index
    page = params[:page_token].present? ? graph.get_link(page_link, chat_id: chat.graph_id) : first_page
    values = Array(page['value'])
    ::MicrosoftTeams::SendService.resolve_uncertain(chat, values, connection.ms_user_id) if params[:page_token].blank?

    render json: { messages: values.map { |message| present(message) }, next_page_token: page_token_for(page['@odata.nextLink']),
                   outgoing: open_outgoing }
  end

  def create
    raise ::MicrosoftTeams::TokenService::ConnectionExpired if connection.expired?

    message = ::MicrosoftTeams::SendService.new(connection, chat).call(client_ref: params[:client_ref], text: params[:text])
    render_outgoing(message)
  rescue ::MicrosoftTeams::SendService::InvalidMessage => e
    render_invalid(e.field)
  end

  private

  def first_page
    graph.get("/me/chats/#{chat.graph_id}/messages", query: { '$top' => PAGE_SIZE, '$orderby' => 'createdDateTime desc' })
  end

  # Sends still waiting, uncertain or failed, so the composer can show them after a reload.
  def open_outgoing
    chat.outgoing_messages.where(status: %i[pending uncertain failed]).order(created_at: :desc).limit(OPEN_OUTGOING_LIMIT)
        .map(&:as_status_json)
  end

  def present(message)
    ::MicrosoftTeams::MessagePresenter.as_json(message, user: current_user, chat: chat, ms_user_id: connection.ms_user_id)
  end

  # sent 201, still pending or uncertain 202, throttled 429 with Retry-After, other failures 422.
  def render_outgoing(message)
    payload = message.as_status_json
    if message.failed? && message.error_code == 'throttled' && message.retry_at
      wait = [(message.retry_at - Time.current).ceil, 1].max
      response.headers['Retry-After'] = wait.to_s
      return render(json: payload.merge(error: 'throttled', retry_after: wait), status: :too_many_requests)
    end

    status = { 'sent' => :created, 'failed' => :unprocessable_content }.fetch(message.status, :accepted)
    render json: payload, status: status
  end

  def render_client_ref_conflict(_error = nil)
    render json: { error: 'client_ref_conflict' }, status: :conflict
  end

  def page_token_for(link)
    return if link.blank?

    data = { 'u' => current_user.id, 'c' => chat.id, 'l' => link }
    encryptor.encrypt_and_sign(data, expires_in: PAGE_TOKEN_TTL, purpose: PAGE_TOKEN_PURPOSE)
  end

  def page_link
    data = encryptor.decrypt_and_verify(params[:page_token].to_s, purpose: PAGE_TOKEN_PURPOSE)
    raise ActionController::BadRequest unless data.is_a?(Hash) && data['u'] == current_user.id && data['c'] == chat.id

    data['l']
  rescue ActiveSupport::MessageEncryptor::InvalidMessage, ActiveSupport::MessageVerifier::InvalidSignature
    raise ActionController::BadRequest
  end

  def encryptor
    @encryptor ||= ActiveSupport::MessageEncryptor.new(Rails.application.key_generator.generate_key(PAGE_TOKEN_PURPOSE, 32))
  end
end
