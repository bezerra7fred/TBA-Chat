# Screen lock of the notebook. With a password set, the notebook answers only
# to a request carrying a valid unlock token in the X-Notebook-Unlock header;
# the token lives in the dashboard memory and is lost on reload or logout.
module NotebookUnlockGuard
  UNLOCK_HEADER = 'X-Notebook-Unlock'.freeze

  private

  def notebook_unlocked?
    @notebook.unlocked_by?(request.headers[UNLOCK_HEADER])
  end

  def ensure_notebook_unlocked
    render_notebook_lock_error('notebooks.locked') unless notebook_unlocked?
  end

  # notebook_lock tells the dashboard that this 401 is the notebook lock, not
  # an expired session, so the user is not signed out.
  def render_notebook_lock_error(key)
    render json: { notebook_lock: true, locked: true, error: I18n.t(key) }, status: :unauthorized
  end
end
