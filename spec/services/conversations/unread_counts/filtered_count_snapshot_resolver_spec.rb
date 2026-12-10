require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::FilteredCountSnapshotResolver do
  let(:account) { create(:account) }
  let(:now) { Time.zone.now }
  let(:lock_manager) { instance_double(Redis::LockManager) }
  let(:resolver) do
    described_class.new(
      account: account,
      now: now,
      store: Conversations::UnreadCounts::FilteredCountStore,
      lock_manager: lock_manager
    )
  end

  def snapshot_result(status:, payload:, version_mismatch: false)
    Conversations::UnreadCounts::FilteredCountStore::SnapshotResult.new(
      status: status,
      payload: payload,
      version_mismatch: version_mismatch
    )
  end

  it 'rebuilds a version-mismatched snapshot before refresh_after' do
    payload = {
      counts: { unattended_count: 6 },
      refresh_after: (now + 4.minutes).iso8601
    }
    state = snapshot_result(status: :stale, payload: payload, version_mismatch: true)
    claim_refresh = -> { raise 'the time throttle must not run on a version mismatch' }

    expect(lock_manager).to receive(:with_lock).and_yield

    result = resolver.resolve(
      scope: :built_in_filter,
      state: state,
      lock_key: 'build-lock',
      claim_refresh: claim_refresh
    ) { { counts: { unattended_count: 2 } } }

    expect(result).to eq(counts: { unattended_count: 2 })
  end

  it 'keeps the stale snapshot when the caller blocks an inline rebuild' do
    payload = { counts: { unattended_count: 6 }, refresh_after: (now + 4.minutes).iso8601 }
    state = snapshot_result(status: :stale, payload: payload, version_mismatch: true)

    expect(lock_manager).not_to receive(:with_lock)

    result = resolver.resolve(
      scope: :filter,
      state: state,
      lock_key: 'build-lock',
      claim_refresh: -> { true },
      forced_refresh_allowed: -> { false }
    ) { { counts: { unattended_count: 2 } } }

    expect(result).to eq(payload)
  end

  it 'still throttles a time-only stale snapshot' do
    payload = { counts: { unattended_count: 6 }, refresh_after: (now + 1.minute).iso8601 }
    state = snapshot_result(status: :stale, payload: payload)

    expect(lock_manager).not_to receive(:with_lock)

    result = resolver.resolve(
      scope: :built_in_filter,
      state: state,
      lock_key: 'build-lock',
      claim_refresh: -> { true }
    ) { { counts: { unattended_count: 2 } } }

    expect(result).to eq(payload)
  end

  it 'rebuilds a time-stale snapshot once the refresh is due and claimed' do
    payload = { counts: { unattended_count: 6 }, refresh_after: (now - 1.second).iso8601 }
    state = snapshot_result(status: :stale, payload: payload)

    expect(lock_manager).to receive(:with_lock).and_yield

    result = resolver.resolve(
      scope: :built_in_filter,
      state: state,
      lock_key: 'build-lock',
      claim_refresh: -> { true }
    ) { { counts: { unattended_count: 2 } } }

    expect(result).to eq(counts: { unattended_count: 2 })
  end
end
