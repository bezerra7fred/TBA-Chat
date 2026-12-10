class Conversations::UnreadCounts::MessageDetector
  attr_reader :account

  def initialize(account)
    @account = account
  end

  def perform
    return { ok: false, reason: 'not_ready', sql: nil, redis: nil } unless store.ready?(account.id)

    expected = ::Conversations::UnreadCounts::MessageTotals.account_total(account.id)
    actual = store.inbox_total(account.id)

    { ok: expected == actual, reason: nil, sql: expected, redis: actual }
  end

  private

  def store
    ::Conversations::UnreadCounts::MessageCountStore
  end
end
