require 'rails_helper'

RSpec.describe AgentNotepad, type: :model do
  let(:account) { create(:account) }
  let(:user) { create(:user, account: account) }

  it 'is unique per account and user' do
    create(:agent_notepad, account: account, user: user)
    duplicate = build(:agent_notepad, account: account, user: user)

    expect(duplicate).not_to be_valid
    expect(duplicate.errors[:user_id]).to be_present
  end

  it 'returns the winning row when two requests race on the unique index' do
    existing = create(:agent_notepad, account: account, user: user, content: 'antigo')
    allow(described_class).to receive(:find_or_create_by!)
      .and_raise(ActiveRecord::RecordNotUnique)

    expect(described_class.for(account: account, user: user)).to eq(existing)
  end
end
