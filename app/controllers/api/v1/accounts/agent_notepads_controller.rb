class Api::V1::Accounts::AgentNotepadsController < Api::V1::Accounts::BaseController
  before_action :agent_notepad

  def show; end

  def update
    @agent_notepad.update!(agent_notepad_params)
  end

  private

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
