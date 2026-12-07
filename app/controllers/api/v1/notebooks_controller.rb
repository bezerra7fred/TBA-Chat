class Api::V1::NotebooksController < Api::BaseController
  include MfaEnforcementGuard
  include NotebookUnlockGuard

  before_action :check_user_mfa_enforcement, if: :authenticate_by_access_token?
  before_action :set_notebook
  before_action :ensure_dashboard_session, only: [:unlock, :update_password, :destroy_password]
  before_action :ensure_notebook_unlocked, only: [:update]

  # A locked notebook shows only that it is locked and the limits: no title,
  # body, excerpt or selected tab.
  def show
    render :locked unless notebook_unlocked?
  end

  def update
    @notebook.update!(notebook_params)
    render :show
  end

  def unlock
    return render_notebook_lock_error('notebooks.wrong_password') unless @notebook.password_matches?(params[:password])

    render json: { unlock_token: @notebook.unlock_token }
  end

  # Sets or changes the password. Changing it needs the current one, and the
  # tokens issued for the old password stop working.
  def update_password
    return render_notebook_lock_error('notebooks.wrong_password') if wrong_current_password?

    @notebook.change_password!(params[:password])
    render json: { unlock_token: @notebook.unlock_token, password_protected: true }
  end

  def destroy_password
    return render_notebook_lock_error('notebooks.wrong_password') if wrong_current_password?

    @notebook.remove_password!
    render json: { password_protected: false }
  end

  private

  # Scoped to the signed-in user on purpose: there is no user id in the route,
  # so one authenticated user cannot reach another user's notebook.
  def set_notebook
    @notebook = Notebook.for(current_user)
  end

  # Unlocking and managing the password belong to the dashboard session only;
  # API and bot tokens get no route around the lock.
  def ensure_dashboard_session
    return unless authenticate_by_access_token?

    render json: { error: I18n.t('notebooks.dashboard_only') }, status: :forbidden
  end

  def wrong_current_password?
    @notebook.locked? && !@notebook.password_matches?(params[:current_password])
  end

  def notebook_params
    params.require(:notebook).permit(:active_tab_id)
  end
end
