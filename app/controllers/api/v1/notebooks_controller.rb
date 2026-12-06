class Api::V1::NotebooksController < Api::BaseController
  include MfaEnforcementGuard

  before_action :check_user_mfa_enforcement, if: :authenticate_by_access_token?
  before_action :set_notebook

  def show; end

  def update
    @notebook.update!(notebook_params)
    render :show
  end

  private

  # Scoped to the signed-in user on purpose: there is no user id in the route,
  # so one authenticated user cannot reach another user's notebook.
  def set_notebook
    @notebook = Notebook.for(current_user)
  end

  def notebook_params
    params.require(:notebook).permit(:active_tab_id)
  end
end
