require 'rails_helper'

# rubocop:disable RSpec/DescribeClass
describe 'Rack::Attack auth throttles' do
  let(:ip) { '203.0.113.7' }

  def throttle_key(name, env)
    Rack::Attack.throttles.fetch(name).block.call(Rack::Attack::Request.new(env))
  end

  def build_env(path, body, content_type)
    {
      'REQUEST_METHOD' => 'POST',
      'PATH_INFO' => path,
      'SCRIPT_NAME' => '',
      'QUERY_STRING' => '',
      'CONTENT_TYPE' => content_type,
      'CONTENT_LENGTH' => body.bytesize.to_s,
      'REMOTE_ADDR' => ip,
      'rack.input' => StringIO.new(body),
      'rack.url_scheme' => 'http',
      'action_dispatch.remote_ip' => ip
    }
  end

  def json_env(body, path = '/auth/sign_in')
    build_env(path, body.to_json, 'application/json')
  end

  def form_env(params, path = '/auth/sign_in')
    build_env(path, Rack::Utils.build_nested_query(params), 'application/x-www-form-urlencoded')
  end

  describe 'login/ip' do
    it 'counts form-encoded password sign-ins by ip' do
      expect(throttle_key('login/ip', form_env({ 'email' => 'a@b.com', 'password' => 'x' }))).to eq(ip)
    end

    it 'counts JSON password sign-ins by ip' do
      expect(throttle_key('login/ip', json_env({ email: 'a@b.com', password: 'x' }))).to eq(ip)
    end

    it 'skips form-encoded verification submissions carrying mfa_token' do
      expect(throttle_key('login/ip', form_env({ 'mfa_token' => 'tok', 'otp_code' => '123456' }))).to be_nil
    end

    it 'skips JSON verification submissions carrying mfa_token' do
      expect(throttle_key('login/ip', json_env({ mfa_token: 'tok', otp_code: '123456' }))).to be_nil
    end
  end

  describe 'login/email' do
    it 'keys JSON password sign-ins by normalized email' do
      key = throttle_key('login/email', json_env({ email: ' User@Example.COM ', password: 'x' }))
      expect(key).to eq('user@example.com')
    end

    it 'keys sign-ins that pass the email via request header' do
      env = build_env('/auth/sign_in', '{"password":"x"}', 'application/json')
      env['HTTP_EMAIL'] = ' User@Example.COM '
      expect(throttle_key('login/email', env)).to eq('user@example.com')
    end

    it 'skips JSON verification submissions carrying mfa_token' do
      expect(throttle_key('login/email', json_env({ mfa_token: 'tok', otp_code: '123456' }))).to be_nil
    end

    it 'skips requests without an email instead of sharing a blank key' do
      expect(throttle_key('login/email', json_env({ otp_code: '123456' }))).to be_nil
    end

    it 'skips a non-string email instead of raising a 500' do
      expect(throttle_key('login/email', json_env({ email: ['a@b.com'], password: 'x' }))).to be_nil
    end

    it 'skips malformed JSON bodies without raising' do
      env = build_env('/auth/sign_in', '{"email": broken', 'application/json')
      expect(throttle_key('login/email', env)).to be_nil
    end
  end

  describe 'malformed query strings' do
    it 'falls back to the per-ip throttle instead of raising on an over-nested query' do
      env = build_env('/auth/sign_in', '{}', 'application/json')
      env['QUERY_STRING'] = "a#{'[b]' * 200}=x"
      expect(throttle_key('login/ip', env)).to eq(ip)
    end
  end

  describe 'mfa_login/ip' do
    it 'counts JSON verification submissions by ip' do
      expect(throttle_key('mfa_login/ip', json_env({ mfa_token: 'tok', otp_code: '123456' }))).to eq(ip)
    end
  end

  describe 'mfa_login/token' do
    it 'keys JSON verification submissions by token' do
      expect(throttle_key('mfa_login/token', json_env({ mfa_token: 'tok', otp_code: '123456' }))).to eq('tok')
    end
  end

  describe 'reset_password/email' do
    it 'keys JSON requests by normalized email' do
      key = throttle_key('reset_password/email', json_env({ email: ' User@Example.COM ' }, '/auth/password'))
      expect(key).to eq('user@example.com')
    end

    it 'skips requests without an email instead of sharing a blank key' do
      expect(throttle_key('reset_password/email', json_env({ redirect_url: '/' }, '/auth/password'))).to be_nil
    end

    it 'ignores the email header, which this endpoint does not honor' do
      env = build_env('/auth/password', '{}', 'application/json')
      env['HTTP_EMAIL'] = 'victim@example.com'
      expect(throttle_key('reset_password/email', env)).to be_nil
    end
  end

  describe 'resend_confirmation/email' do
    it 'skips requests without an email instead of sharing a blank key' do
      expect(throttle_key('resend_confirmation/email', json_env({}, '/resend_confirmation'))).to be_nil
    end
  end

  describe 'API user throttles' do
    let(:env) { Rack::MockRequest.env_for('/api/v2/accounts/1/reports', 'REMOTE_ADDR' => ip) }

    it 'shares the reports key for legacy and bearer API tokens' do
      name = '/api/v2/accounts/:account_id/reports/user'
      expect(throttle_key(name, env.merge('HTTP_API_ACCESS_TOKEN' => 'api-token'))).to eq('api-token:1')
      expect(throttle_key(name, env.merge('HTTP_AUTHORIZATION' => 'bearer   api-token'))).to eq('api-token:1')
    end

    it 'keys reports drilldown by the bearer API token' do
      env = Rack::MockRequest.env_for('/api/v2/accounts/1/reports/drilldown', 'HTTP_AUTHORIZATION' => 'Bearer api-token')
      expect(throttle_key('/api/v2/accounts/:account_id/reports/drilldown/user', env)).to eq('api-token:1')
    end

    it 'keys conversation meta by the bearer API token' do
      env = Rack::MockRequest.env_for('/api/v1/accounts/1/conversations/meta', 'HTTP_AUTHORIZATION' => 'Bearer api-token')
      expect(throttle_key('/api/v1/accounts/:account_id/conversations/meta/user', env)).to eq('api-token:1')
    end

    it 'gives the bearer token precedence over other identity headers' do
      headers = { 'HTTP_AUTHORIZATION' => 'Bearer api-token', 'HTTP_UID' => 'other-user', 'HTTP_API_ACCESS_TOKEN' => 'other-token' }
      expect(throttle_key('/api/v2/accounts/:account_id/reports/user', env.merge(headers))).to eq('api-token:1')
    end

    it 'preserves dashboard UID keys with and without encoded bearer credentials' do
      credentials = { uid: 'user@example.com', client: 'client', 'access-token': 'session-token' }
      encoded = Base64.strict_encode64(credentials.to_json)
      name = '/api/v2/accounts/:account_id/reports/user'
      expect(throttle_key(name, env.merge('HTTP_UID' => credentials[:uid]))).to eq('user@example.com:1')
      expect(throttle_key(name, env.merge('HTTP_AUTHORIZATION' => "Bearer #{encoded}"))).to eq('user@example.com:1')
      expect(throttle_key(name, env.merge('HTTP_AUTHORIZATION' => "Bearer junk #{encoded}"))).to eq('user@example.com:1')
    end

    it 'skips missing and empty credentials' do
      name = '/api/v2/accounts/:account_id/reports/user'
      expect(throttle_key(name, env)).to be_nil
      expect(throttle_key(name, env.merge('HTTP_AUTHORIZATION' => 'Bearer', 'HTTP_API_ACCESS_TOKEN' => 'api-token'))).to be_nil
    end
  end

  describe 'notebook password attempts' do
    name = '/api/v1/notebook/password_attempts'

    it 'keys unlock and password changes by the dashboard UID' do
      %w[/api/v1/notebook/unlock /api/v1/notebook/password].each do |path|
        env = Rack::MockRequest.env_for(path, :method => 'POST', 'HTTP_UID' => 'user@example.com')
        expect(throttle_key(name, env)).to eq('user@example.com')
      end
    end

    it 'ignores reads and other notebook paths' do
      expect(throttle_key(name, Rack::MockRequest.env_for('/api/v1/notebook', :method => 'GET', 'HTTP_UID' => 'u'))).to be_nil
      expect(throttle_key(name, Rack::MockRequest.env_for('/api/v1/notebook_tabs', :method => 'POST', 'HTTP_UID' => 'u'))).to be_nil
    end
  end

  describe 'normalized paths' do
    # PATH_INFO is set directly: Rack::MockRequest would read a leading // as a host name.
    def env_for(path, method: 'POST', uid: 'u')
      Rack::MockRequest.env_for('/', :method => method, 'HTTP_UID' => uid).merge('PATH_INFO' => path)
    end

    def login_env(path)
      form_env({ 'email' => 'a@b.com', 'password' => 'x' }, path)
    end

    login_paths = %w[/auth//sign_in //auth/sign_in /auth/sign_in/ /auth/sign_in// /auth/sign_in.json /auth/sign_in.json/
                     /auth/sign%5Fin /auth/%73ign_in /auth/sign_in%2Ejson /%61uth//sign_in]
    unlock_paths = %w[/api/v1//notebook/unlock /api/v1/notebook//unlock //api/v1/notebook/unlock /api/v1/notebook/unlock/
                      /api/v1/notebook/unlock.json /api/v1/notebook/unlock.json/ /api/v%31/notebook/unlock
                      /api/v1/notebook/unl%6Fck /api/v1//notebook/password]

    it 'keeps the login limits with repeated slashes, extensions and percent-encoded characters' do
      login_paths.each do |path|
        expect(throttle_key('login/ip', login_env(path))).to eq(ip), path
        expect(throttle_key('login/email', login_env(path))).to eq('a@b.com'), path
      end
    end

    it 'keeps the notebook unlock limit with repeated slashes, extensions and percent-encoded characters' do
      unlock_paths.each do |path|
        expect(throttle_key('/api/v1/notebook/password_attempts', env_for(path))).to eq('u'), path
      end
    end

    it 'normalizes encoded digits for id-based rules' do
      %w[/api/v1/accounts/%31%32//conversations/7 /api/v1/accounts/%31%32/conversations/7.json/].each do |path|
        expect(throttle_key('/api/v1/accounts/:account_id/conversations/:id DELETE', env_for(path, method: 'DELETE'))).to eq('12'), path
      end
    end

    it 'keys the account rules that read the path with the same normalization' do
      {
        '/api/v1/accounts/:account_id/contacts/search' => '/api/v1/accounts/%31%32//contacts/search.json/',
        '/api/v1/accounts/:account_id/upload' => '/api/v1//accounts/%31%32/upload',
        '/api/v1/accounts/:account_id/conversations/:conversation_id/transcript' => '/api/v1/accounts/%31%32/conversations/7//transcript',
        '/api/v2/accounts/:account_id/reports' => '/api/v2//accounts/%31%32/reports/summary'
      }.each do |name, path|
        expect(throttle_key(name, env_for(path, method: 'GET'))).to eq('12'), name
      end
    end

    it 'counts HEAD like GET on the read-only user throttles' do
      meta = '/api/v1/accounts/:account_id/conversations/meta/user'
      drilldown = '/api/v2/accounts/:account_id/reports/drilldown/user'

      %w[GET HEAD].each do |method|
        expect(throttle_key(meta, env_for('/api/v1/accounts/%31%32//conversations/meta.json/', method: method))).to eq('u:12'), method
        expect(throttle_key(drilldown, env_for('/api/v2/accounts/12/reports/drilldown/', method: method))).to eq('u:12'), method
      end
      expect(throttle_key(meta, env_for('/api/v1/accounts/12/conversations/meta', method: 'POST'))).to be_nil
      expect(throttle_key('/api/v1/notebook/password_attempts', env_for('/api/v1/notebook/unlock', method: 'HEAD'))).to be_nil
    end

    it 'falls back to the raw path on an invalid encoding' do
      request = Rack::Attack::Request.new(Rack::MockRequest.env_for('/auth/sign_in'))
      allow(request).to receive(:path).and_return('/auth/%E9//sign_in')

      expect(request.path_without_extensions).to eq('/auth/%E9/sign_in')
    end

    it 'throttles every login and unlock path that the router accepts' do
      { 'login/ip' => ['/auth/sign_in', *login_paths],
        '/api/v1/notebook/password_attempts' => ['/api/v1/notebook/unlock', *unlock_paths] }.each do |name, paths|
        expected = Rails.application.routes.recognize_path(paths.first, method: 'POST').slice(:controller, :action)
        routed = paths.select do |path|
          Rails.application.routes.recognize_path(path, method: 'POST').slice(:controller, :action) == expected
        rescue ActionController::RoutingError
          false
        end

        expect(routed.size).to be > 1, name
        routed.each do |path|
          env = name == 'login/ip' ? login_env(path) : env_for(path)
          expect(throttle_key(name, env)).to be_present, "#{name} #{path}"
        end
      end
    end
  end

  describe 'personal Teams chats' do
    send_rule = '/api/v1/teams/chats/:id/messages POST'
    read_rule = '/api/v1/teams/chats/:id/messages GET'
    image_rule = '/api/v1/teams/hosted_content'
    message_paths = %w[/api/v1/teams/chats/12/messages /api/v1/teams/chats/12/messages.json /api/v1/teams/chats/12/messages.json/
                       /api/v1/teams/chats/12/messages/ /api/v1/teams//chats/12/messages /api/v1/teams/chats/12//messages
                       //api/v1/teams/chats/12/messages /api/v1/teams/chats/%31%32/messages /api/v1/teams/chats/abc/messages
                       /api/v1/teams/chats/12%2Fx/messages /api/v1/teams/chats/12%2Ex/messages]
    image_paths = %w[/api/v1/teams/hosted_content /api/v1/teams/hosted_content.json /api/v1/teams/hosted_content.json/
                     /api/v1/teams/hosted_content/ /api/v1//teams/hosted_content /api/v1/teams/hosted%5Fcontent]

    # PATH_INFO is set directly: Rack::MockRequest would read a leading // as a host name.
    def teams_env(path, method)
      Rack::MockRequest.env_for('/?token=a.b', :method => method, 'HTTP_UID' => 'user@example.com').merge('PATH_INFO' => path)
    end

    it 'keys sending by user on every path variant' do
      message_paths.each do |path|
        expect(throttle_key(send_rule, teams_env(path, 'POST'))).to eq('user@example.com'), path
      end
    end

    it 'keys thread reads and inline images by user for GET and HEAD' do
      %w[GET HEAD].each do |method|
        message_paths.each do |path|
          expect(throttle_key(read_rule, teams_env(path, method))).to eq('user@example.com'), "#{method} #{path}"
        end
        image_paths.each do |path|
          expect(throttle_key(image_rule, teams_env(path, method))).to eq('user@example.com'), "#{method} #{path}"
        end
      end
    end

    it 'throttles every message and image path that the router accepts' do
      { [send_rule, 'POST'] => message_paths, [read_rule, 'GET'] => message_paths, [image_rule, 'GET'] => image_paths }
        .each do |(name, method), paths|
        expected = Rails.application.routes.recognize_path(paths.first, method: method).slice(:controller, :action)
        routed = paths.select do |path|
          Rails.application.routes.recognize_path(path, method: method).slice(:controller, :action) == expected
        rescue ActionController::RoutingError
          false
        end

        expect(routed.size).to be > 1, name
        routed.each { |path| expect(throttle_key(name, teams_env(path, method))).to be_present, "#{name} #{path}" }
      end
    end

    it 'leaves the other Teams endpoints and methods alone' do
      expect(throttle_key(send_rule, teams_env('/api/v1/teams/chats/12/messages', 'GET'))).to be_nil
      expect(throttle_key(read_rule, teams_env('/api/v1/teams/chats/12/messages', 'POST'))).to be_nil
      expect(throttle_key(read_rule, teams_env('/api/v1/teams/chats', 'GET'))).to be_nil
      expect(throttle_key(send_rule, teams_env('/api/v1/teams/chats/12/read', 'POST'))).to be_nil
      expect(throttle_key(send_rule, teams_env('/api/v1/teams/chats/12/messages/extra', 'POST'))).to be_nil
      expect(throttle_key(image_rule, teams_env('/api/v1/teams/hosted_content', 'POST'))).to be_nil
    end
  end

  describe 'id segments' do
    # PATH_INFO is set directly: Rack::MockRequest would decode or reinterpret some of these paths.
    def id_env(path, method)
      Rack::MockRequest.env_for('/', :method => method, 'HTTP_UID' => 'u').merge('PATH_INFO' => path)
    end

    # The router hands these ids to the controller as "12/x", "12.x" and "12x", which find casts to 12.
    account_ids = %w[12 %31%32 12%2Fx 12%2Ex 12x 012]
    rules = {
      '/api/v1/accounts/:account_id/contacts/search' => ['GET', '/api/v1/accounts/%s/contacts/search', '12'],
      '/api/v1/accounts/:account_id/upload' => ['POST', '/api/v1/accounts/%s/upload', '12'],
      '/api/v1/accounts/:account_id/conversations/:conversation_id/transcript' =>
        ['POST', '/api/v1/accounts/%s/conversations/7%%2Fy/transcript', '12'],
      '/api/v1/accounts/:account_id/conversations/:id DELETE' => ['DELETE', '/api/v1/accounts/%s/conversations/7%%2Ey', '12'],
      '/api/v1/accounts/:account_id/agents POST' => ['POST', '/api/v1/accounts/%s/agents/bulk_create', '12'],
      '/api/v1/accounts/:account_id/agents/:id DELETE' => ['DELETE', '/api/v1/accounts/%s/agents/3%%2Fz', '12'],
      '/api/v2/accounts/:account_id/reports' => ['GET', '/api/v2/accounts/%s/reports/summary', '12'],
      '/api/v2/accounts/:account_id/reports/user' => ['GET', '/api/v2/accounts/%s/reports/summary', 'u:12'],
      '/api/v2/accounts/:account_id/reports/drilldown/user' => ['GET', '/api/v2/accounts/%s/reports/drilldown', 'u:12'],
      '/api/v1/accounts/:account_id/conversations/meta/user' => ['HEAD', '/api/v1/accounts/%s/conversations/meta', 'u:12']
    }

    it 'keys every account rule by the id that Rails casts' do
      rules.each do |name, (method, template, key)|
        account_ids.each do |id|
          path = format(template, id)
          expect(throttle_key(name, id_env(path, method))).to eq(key), "#{name} #{path}"
        end
      end
    end

    it 'routes those ids to the same action, so each variant really needs the limit' do
      rules.each_value do |method, template, _key|
        verb = method == 'HEAD' ? 'GET' : method
        expected = Rails.application.routes.recognize_path(format(template, '12'), method: verb).slice(:controller, :action)

        %w[12%2Fx 12%2Ex 12x].each do |id|
          path = format(template, id)
          expect(Rails.application.routes.recognize_path(path, method: verb).slice(:controller, :action)).to eq(expected), path
        end
      end
    end

    it 'cuts the extension of the last segment only and keeps an encoded slash inside its segment' do
      {
        '/api/v1/accounts/12%2Ex/contacts/search.json/' => '/api/v1/accounts/12.x/contacts/search',
        '/api/v1/accounts/12%2Fx//conversations/7' => '/api/v1/accounts/12%2Fx/conversations/7',
        '/api/v1/accounts/1.5/upload' => '/api/v1/accounts/1.5/upload',
        '/auth/sign_in%2Ejson' => '/auth/sign_in',
        '/.json' => '/',
        '//' => '/'
      }.each do |path, normalized|
        expect(Rack::Attack::Request.new(id_env(path, 'GET')).path_without_extensions).to eq(normalized), path
      end
    end
  end

  describe 'throttle event logging' do
    it 'masks bearer tokens even when a UID header is supplied' do
      env = Rack::MockRequest.env_for('/api/v2/accounts/1/reports',
                                      'HTTP_AUTHORIZATION' => 'Bearer api-token-secret', 'HTTP_UID' => 'spoofed-user')
      request = Rack::Attack::Request.new(env)

      expect(Rails.logger).to receive(:warn).with(a_string_including('user_identifier: "api-t...[REDACTED]"'))
      ActiveSupport::Notifications.instrument('throttle.rack_attack', request: request)
    end

    it 'logs the dashboard UID for encoded bearer credentials' do
      credentials = { uid: 'user@example.com', client: 'client', 'access-token': 'session-token' }
      env = Rack::MockRequest.env_for('/api/v2/accounts/1/reports',
                                      'HTTP_AUTHORIZATION' => "Bearer #{Base64.strict_encode64(credentials.to_json)}")
      request = Rack::Attack::Request.new(env)

      expect(Rails.logger).to receive(:warn).with(a_string_including('user_identifier: "user@example.com"'))
      ActiveSupport::Notifications.instrument('throttle.rack_attack', request: request)
    end

    it 'logs which rule matched' do
      env = form_env({ 'email' => 'a@b.com', 'password' => 'x' })
      env['rack.attack.matched'] = 'login/ip'
      request = Rack::Attack::Request.new(env)

      expect(Rails.logger).to receive(:warn).with(a_string_including('matched_rule: "login/ip"'))
      ActiveSupport::Notifications.instrument('throttle.rack_attack', request: request)
    end
  end
end

# rubocop:enable RSpec/DescribeClass
