require 'rails_helper'

# rubocop:disable RSpec/DescribeClass
describe 'Personal Teams chats privacy settings' do
  it 'filters message content, chat details, Teams ids and tokens from logs' do
    filter = ActiveSupport::ParameterFilter.new(Rails.application.config.filter_parameters)
    params = { 'text' => 'oi', 'message' => 'oi', 'topic' => 'Projeto', 'members' => 'Ana', 'chat_id' => '19:x@thread.v2',
               'client_ref' => 'uuid', 'page_token' => 'p', 'token' => 't', 'code' => 'c', 'state' => 's', 'content' => 'oi',
               'country_code' => 'BR' }

    filtered = filter.filter(params)

    expect(filtered.except('country_code').values).to all(eq('[FILTERED]'))
    expect(filtered['country_code']).to eq('BR')
  end

  it 'schedules the chat list sync every minute' do
    schedule = Sidekiq::Cron::Support.load_yaml(ERB.new(Rails.root.join('config/schedule.yml').read).result)

    expect(schedule['trigger_microsoft_teams_sync_job']).to include('cron' => '*/1 * * * *', 'class' => 'MicrosoftTeams::ScheduleSyncJob')
  end

  describe MicrosoftTeams::SentryScrubber do
    # Same writers as Sentry::RequestInterface (the gem is only loaded when a DSN is set).
    def event_for(url)
      request = Struct.new(:url, :data, :query_string, :cookies, :headers)
                      .new(url, { 'text' => 'segredo' }, 'token=abc', { 'session' => 'x' }, { 'Cookie' => 'x' })
      Struct.new(:request).new(request)
    end

    it 'drops request data, query string, cookies and headers of the Teams endpoints' do
      %w[https://chat.test/api/v1/teams/chats/1/messages https://chat.test/microsoft/teams/callback].each do |url|
        request = described_class.call(event_for(url)).request

        expect([request.data, request.query_string, request.cookies, request.headers]).to eq([nil, nil, nil, {}]), url
      end
    end

    it 'leaves other events alone' do
      request = described_class.call(event_for('https://chat.test/api/v1/accounts/1/conversations')).request

      expect(request.data).to eq('text' => 'segredo')
    end
  end
end
# rubocop:enable RSpec/DescribeClass
