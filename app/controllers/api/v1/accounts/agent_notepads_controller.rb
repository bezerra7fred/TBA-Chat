class Api::V1::Accounts::AgentNotepadsController < Api::V1::Accounts::BaseController
  before_action :ensure_account_membership
  before_action :agent_notepad, only: [:show]

  def show; end

  def update
    # `.for` resolves the unique-index race between two tabs opening the
    # notepad at the same time instead of failing the save.
    @agent_notepad = AgentNotepad.for(account: Current.account, user: Current.user)
    @agent_notepad.update!(agent_notepad_params)
  end

  private

  # EnsureCurrentAccountHelper renders 401 but does not halt the request
  # (#7917), so another account could still reach the action and create a row.
  # This callback stops the chain even when the base controller already rendered.
  def ensure_account_membership
    return if Current.user && Current.account&.account_users&.exists?(user_id: Current.user.id)

    head :unauthorized unless performed?
    throw :abort
  end

  # Scoped to the signed-in user on purpose: the account check comes from the
  # base controller, and no other agent's notepad can be reached through it.
  def agent_notepad
    @agent_notepad ||= AgentNotepad.find_or_initialize_by(
      account: Current.account,
      user: Current.user
    )
  end

  def agent_notepad_params
    params.require(:agent_notepad).permit(:content)
  end
end
