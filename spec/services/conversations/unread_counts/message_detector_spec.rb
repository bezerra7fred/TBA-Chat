require 'rails_helper'

RSpec.describe Conversations::UnreadCounts::MessageDetector do
  let(:account) { create(:account) }
  let(:inbox) { create(:inbox, account: account) }
  let(:store) { Conversations::UnreadCounts::MessageCountStore }
  let(:builder) { Conversations::UnreadCounts::MessageBuilder.new(account) }

  after { store.clear_account!(account.id) }

  it 'reports ok when Redis matches Postgres' do
    create_unread_conversation(account: account, inbox: inbox)
    builder.build!

    expect(described_class.new(account).perform).to include(ok: true, sql: 1, redis: 1)
  end

  it 'reports a mismatch without changing the counters' do
    conversation = create_unread_conversation(account: account, inbox: inbox)
    builder.build!
    create(:message, account: account, inbox: inbox, conversation: conversation, message_type: :incoming, created_at: 3.minutes.ago)

    result = described_class.new(account).perform

    expect(result).to include(ok: false, sql: 2, redis: 1)
  end

  it 'reports not_ready before the first build' do
    expect(described_class.new(account).perform).to include(ok: false, reason: 'not_ready')
  end
end
