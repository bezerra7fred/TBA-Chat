require 'rails_helper'

RSpec.describe TeamsChat do
  let(:user) { create(:user) }

  describe 'unread state' do
    it 'uses the newest of the Teams and local read markers and ignores my own last message' do
      at = 10.minutes.ago
      never_read = create(:teams_chat, user: user, last_message_at: at)
      read_in_teams = create(:teams_chat, user: user, last_message_at: at, viewpoint_read_at: at + 1.second)
      read_here = create(:teams_chat, user: user, last_message_at: at, viewpoint_read_at: at - 1.hour, local_read_at: at)
      mine = create(:teams_chat, user: user, last_message_at: at, last_message_from_me: true)
      empty = create(:teams_chat, user: user, last_message_at: nil)

      expect(described_class.unread).to contain_exactly(never_read)
      expect([never_read, read_in_teams, read_here, mine, empty].map(&:unread?)).to eq([true, false, false, false, false])
    end
  end

  it 'titles a chat by its topic or the other members and caps the members list' do
    chat = build(:teams_chat, user: user, member_list: [{ 'id' => 'me', 'name' => 'Eu' }, { 'id' => 'a', 'name' => 'Ana' },
                                                        { 'id' => 'b', 'name' => 'Bruno' }])
    expect(chat.title('me')).to eq('Ana, Bruno')

    chat.topic = 'Projeto X'
    expect(chat.title('me')).to eq('Projeto X')

    chat.member_list = Array.new(60) { |index| { 'id' => index.to_s, 'name' => "M#{index}" } }
    expect(chat.member_list.size).to eq(TeamsChat::MAX_MEMBERS)
  end

  it 'encrypts topic, members and preview at rest' do
    chat = create(:teams_chat, user: user, topic: 'Projeto X', last_message_preview: 'Valor da proposta')
    raw = described_class.connection.select_one("SELECT topic, members, last_message_preview FROM teams_chats WHERE id = #{chat.id}")

    expect(raw.values.join).not_to include('Projeto X', 'Pessoa Teste', 'Valor da proposta')
  end

  it 'keys the outgoing digest with a server secret and normalises whitespace' do
    expect(TeamsOutgoingMessage.digest("Olá \n mundo")).to eq(TeamsOutgoingMessage.digest('Olá mundo'))
    expect(TeamsOutgoingMessage.digest('ok')).not_to eq(Digest::SHA256.hexdigest('ok'))
  end
end
