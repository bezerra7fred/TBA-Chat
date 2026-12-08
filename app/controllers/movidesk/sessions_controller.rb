class Movidesk::SessionsController < DashboardController
  TICKET_NUMBER = /\A\d{1,10}\z/
  UNSAFE_FETCH_SITES = %w[cross-site same-site].freeze

  before_action :set_account
  before_action :ensure_movidesk_account
  before_action :set_no_store_headers
  before_action :reject_cross_site_request

  def show
    base_url = movidesk_base_url
    api_token = GlobalConfig.get_value('MOVIDESK_API_TOKEN').to_s.strip
    return redirect_to base_url, allow_other_host: true unless eligible_user?
    return redirect_to base_url, allow_other_host: true if api_token.blank? || movidesk_account_id.blank?

    login_token = generate_login_token(api_token)
    return redirect_to base_url, allow_other_host: true if login_token.blank?

    redirect_to access_url(base_url, login_token), allow_other_host: true
  end

  private

  # The dashboard signs the SPA in with the cw_d_session_info cookie. Read it
  # first so an inactive Rails session cannot redirect before the eligibility
  # check; fall back to the session afterwards.
  def authenticated_user
    user_from_auth_cookie || super
  end

  def user_from_auth_cookie
    auth = JSON.parse(cookies['cw_d_session_info'].to_s)
    return if auth['uid'].blank? || auth['access-token'].blank? || auth['client'].blank?

    user = User.find_by(uid: auth['uid'])
    user if user&.valid_token?(auth['access-token'], auth['client'])
  rescue JSON::ParserError
    nil
  end

  def set_account
    @user = authenticated_user
    return head :unauthorized unless @user

    @account = @user.accounts.find_by(id: params[:account_id])
    head :not_found unless @account
  end

  # The account restriction is optional: without MOVIDESK_ACCOUNT_ID the
  # endpoint only opens the normal Movidesk login. When it is configured, any
  # other account gets 404: membership alone is not enough because an agent
  # from another account could share the same e-mail address.
  def ensure_movidesk_account
    expected_id = movidesk_account_id
    return if expected_id.blank?

    head :not_found if @account.id.to_s != expected_id
  end

  def set_no_store_headers
    response.headers['Cache-Control'] = 'no-store'
    response.headers['Referrer-Policy'] = 'no-referrer'
  end

  def reject_cross_site_request
    fetch_site = request.headers['Sec-Fetch-Site'].to_s.downcase
    head :forbidden if UNSAFE_FETCH_SITES.include?(fetch_site)
  end

  def eligible_user?
    @user.confirmed? &&
      @user.active_for_authentication? &&
      @user.unconfirmed_email.blank?
  rescue StandardError
    false
  end

  def movidesk_base_url
    ENV.fetch('MOVIDESK_BASE_URL', 'https://tbatecnologia.movidesk.com')
       .to_s.sub(%r{/+\z}, '')
  end

  def movidesk_account_id
    ENV.fetch('MOVIDESK_ACCOUNT_ID', nil).to_s.strip
  end

  def generate_login_token(api_token)
    response = HTTParty.get(
      'https://api.movidesk.com/public/v1/login/generateToken',
      query: { token: api_token, username: @user.email },
      timeout: 5
    )
    return unless response.code == 200

    parsed = JSON.parse(response.body)
    token = parsed.is_a?(Hash) ? parsed['token'] : parsed
    token.to_s.presence
  rescue StandardError
    nil
  end

  def access_url(base_url, login_token)
    query = { loginToken: login_token, url: ticket_target }.to_query
    "#{base_url}/ExternalLoginToken/AccessUrl?#{query}"
  end

  def ticket_target
    ticket = params[:ticket].to_s
    ticket.match?(TICKET_NUMBER) ? "/Ticket/Edit/#{ticket}" : '/'
  end
end
