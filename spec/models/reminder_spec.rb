require 'rails_helper'

RSpec.describe Reminder do
  let(:user) { create(:user) }

  describe 'validations' do
    it 'requires a message between 1 and 500 characters' do
      expect(build(:reminder, user: user, message: '')).not_to be_valid
      expect(build(:reminder, user: user, message: '   ')).not_to be_valid
      expect(build(:reminder, user: user, message: 'a' * 500)).to be_valid
      expect(build(:reminder, user: user, message: 'a' * 501)).not_to be_valid
    end

    it 'requires a date and time' do
      reminder = build(:reminder, user: user, remind_at: nil)

      expect(reminder).not_to be_valid
      expect(reminder.errors[:remind_at]).to be_present
    end

    it 'refuses an unknown status instead of raising' do
      reminder = build(:reminder, user: user, status: 'archived')

      expect(reminder).not_to be_valid
      expect(reminder.errors[:status]).to be_present
    end

    it 'defaults to pending with the alert on' do
      reminder = create(:reminder, user: user)

      expect(reminder).to be_pending
      expect(reminder.remind_enabled).to be(true)
    end

    it 'enforces the message length in the database too' do
      reminder = create(:reminder, user: user)

      # Skipping validations on purpose: the check constraint is the last guard.
      # rubocop:disable Rails/SkipsModelValidations
      expect { reminder.update_column(:message, 'a' * 501) }.to raise_error(ActiveRecord::StatementInvalid)
      # rubocop:enable Rails/SkipsModelValidations
    end
  end

  describe 'message kept as literal text' do
    it 'keeps plain text, symbols and line breaks' do
      reminder = create(:reminder, user: user, message: "Pagar boleto & conferir <3\nAté 18h")

      expect(reminder.message).to eq("Pagar boleto & conferir <3\nAté 18h")
    end

    it 'keeps words between angle brackets' do
      reminder = create(:reminder, user: user, message: 'ligar <cliente> amanhã')

      expect(reminder.reload.message).to eq('ligar <cliente> amanhã')
    end

    it 'stores markup as typed, without removing or encoding it' do
      typed = '<b>Reunião</b> <script>alert(1)</script> &amp;'
      reminder = create(:reminder, user: user, message: "  #{typed}  ")

      expect(reminder.reload.message).to eq(typed)
    end
  end

  describe 'ordering and state changes' do
    it 'orders by date and time, then id' do
      later = create(:reminder, user: user, remind_at: 2.days.from_now)
      sooner = create(:reminder, user: user, remind_at: 1.day.from_now)
      tied = create(:reminder, user: user, remind_at: sooner.remind_at)

      expect(user.reminders.chronological.to_a).to eq([sooner, tied, later])
    end

    it 'completes and reopens' do
      reminder = create(:reminder, user: user)

      reminder.complete!
      expect(reminder.reload).to be_done

      reminder.reopen!
      expect(reminder.reload).to be_pending
    end
  end

  it 'limits the number of reminders per user' do
    stub_const('Reminder::MAX_PER_USER', 2)
    create_list(:reminder, 2, user: user)

    reminder = build(:reminder, user: user)

    expect(reminder).not_to be_valid
    expect(reminder.errors[:base]).to include(I18n.t('reminders.limit_reached'))
  end

  it 'is removed with its user' do
    create(:reminder, user: user)

    expect { user.destroy! }.to change(described_class, :count).by(-1)
  end
end
