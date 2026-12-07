module OutlookMailHelpers
  GRAPH = 'https://graph.microsoft.com/v1.0'.freeze

  def stub_outlook_app_config(tenant: 'tenant-test-id')
    allow(GlobalConfigService).to receive(:load).and_call_original
    allow(GlobalConfigService).to receive(:load).with('AZURE_APP_ID', nil).and_return('app-id')
    allow(GlobalConfigService).to receive(:load).with('AZURE_APP_SECRET', nil).and_return('app-secret')
    allow(GlobalConfigService).to receive(:load).with('AZURE_TENANT_ID', nil).and_return(tenant)
  end

  def graph_json(body, status: 200, headers: {})
    { status: status, body: body.to_json, headers: { 'Content-Type' => 'application/json' }.merge(headers) }
  end

  def bearer(token)
    { 'Authorization' => "Bearer #{token}" }
  end
end

RSpec.configure do |config|
  config.include OutlookMailHelpers
end
