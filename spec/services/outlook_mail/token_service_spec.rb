require 'rails_helper'

RSpec.describe OutlookMail::TokenService do
  let(:token_url) { 'https://login.microsoftonline.com/tenant-test-id/oauth2/v2.0/token' }
  let(:connection) { create(:personal_outlook_connection, access_token: 'old-access', refresh_token: 'old-refresh') }

  before { stub_outlook_app_config }

  it 'returns a fresh token without calling Microsoft' do
    expect(described_class.new(connection).access_token).to eq('old-access')
    expect(a_request(:post, token_url)).not_to have_been_made
  end

  it 'renews an expiring token and keeps the rotated refresh token' do
    connection.update!(access_token_expires_at: 1.minute.from_now)
    stub_request(:post, token_url)
      .with(body: hash_including('grant_type' => 'refresh_token', 'refresh_token' => 'old-refresh'))
      .to_return(graph_json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600, token_type: 'Bearer' }))

    expect(described_class.new(connection).access_token).to eq('new-access')
    connection.reload
    expect(connection.refresh_token).to eq('new-refresh')
    expect(connection.access_token_expires_at).to be > 50.minutes.from_now
    expect(connection).to be_connected
  end

  it 'marks the connection expired on invalid_grant and drops the access token' do
    connection.update!(access_token_expires_at: 1.minute.ago)
    stub_request(:post, token_url).to_return(graph_json({ error: 'invalid_grant', error_description: 'AADSTS70008' }, status: 400))

    expect { described_class.new(connection).access_token }.to raise_error(described_class::ConnectionExpired)
    connection.reload
    expect(connection).to be_expired
    expect(connection.access_token).to be_nil
    expect(connection.last_error_code).to eq('invalid_grant')
  end

  it 'does not refresh again when another worker refreshed while it waited for the lock' do
    stale = PersonalOutlookConnection.find(connection.id)
    stale.access_token_expires_at = 1.minute.ago
    connection.update!(access_token: 'refreshed-elsewhere', access_token_expires_at: 1.hour.from_now)

    expect(described_class.new(stale).access_token).to eq('refreshed-elsewhere')
    expect(a_request(:post, token_url)).not_to have_been_made
  end

  it 'gives up when the refresh lock stays taken' do
    connection.update!(access_token_expires_at: 1.minute.ago)
    stub_const("#{described_class}::LOCK_WAIT", 0.3)
    Redis::Alfred.set(format(described_class::LOCK_KEY, id: connection.id), 'someone-else', ex: 30)

    expect { described_class.new(connection).access_token }.to raise_error(described_class::RefreshFailed)
  ensure
    Redis::Alfred.delete(format(described_class::LOCK_KEY, id: connection.id))
  end

  it 'refuses to hand out tokens for an expired connection' do
    connection.update!(status: :expired)

    expect { described_class.new(connection).access_token }.to raise_error(described_class::ConnectionExpired)
  end
end
