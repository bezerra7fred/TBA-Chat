class Api::V1::RemindersController < Api::BaseController
  include MfaEnforcementGuard

  before_action :check_user_mfa_enforcement, if: :authenticate_by_access_token?
  before_action :set_reminder, only: [:update, :destroy, :complete, :reopen]

  def index
    @reminders = reminders.chronological
  end

  def create
    @reminder = reminders.create!(reminder_params)
    render :show, status: :created
  end

  def update
    @reminder.update!(reminder_params)
    render :show
  end

  def destroy
    @reminder.destroy!
    head :no_content
  end

  def complete
    @reminder.complete!
    render :show
  end

  def reopen
    @reminder.reopen!
    render :show
  end

  private

  # Every lookup starts at the signed-in user, and no route takes a user id,
  # so a reminder of another user answers 404.
  def reminders
    current_user.reminders
  end

  def set_reminder
    @reminder = reminders.find(params[:id])
  end

  def reminder_params
    params.require(:reminder).permit(:message, :remind_at, :remind_enabled, :status)
  end
end
