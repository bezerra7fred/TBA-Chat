class Movidesk::SessionsController < DashboardController
  before_action :set_account
  before_action :set_no_store_headers

  def show
    base_url = movidesk_base_url
    api_token = GlobalConfig.get_value('MOVIDESK_API_TOKEN').to_s.strip
    return redirect_to base_url, allow_other_host: true if api_token.blank?

    login_token = generate_login_token(api_token)
    return redirect_to base_url, allow_other_host: true if login_token.blank?

    redirect_to access_url(base_url, login_token), allow_other_host: true
  end

  private

  # The dashboard signs the SPA in with the cw_d_session_info cookie. Fall back
  # to it when the Rails session is not available after the token sign-in.
  def authenticated_user
    super || user_from_auth_cookie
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

  def set_no_store_headers
    response.headers['Cache-Control'] = 'no-store'
    response.headers['Referrer-Policy'] = 'no-referrer'
  end

  def movidesk_base_url
    ENV.fetch('MOVIDESK_BASE_URL', 'https://tbatecnologia.movidesk.com')
       .to_s.sub(%r{/+\z}, '')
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
    target = params[:ticket].present? ? "/Ticket/Edit/#{params[:ticket]}" : '/'
    query = { loginToken: login_token, url: target }.to_query
    "#{base_url}/ExternalLoginToken/AccessUrl?#{query}"
  end
end
