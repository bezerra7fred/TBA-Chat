class Api::V1::NotebookTabsController < Api::BaseController
  include MfaEnforcementGuard
  include NotebookUnlockGuard

  before_action :check_user_mfa_enforcement, if: :authenticate_by_access_token?
  before_action :set_notebook
  # Every write needs the unlock token while the notebook has a password.
  before_action :ensure_notebook_unlocked
  before_action :set_tab, only: [:update, :destroy, :archive, :reopen]

  def create
    attributes = tab_attributes
    @tab = nil
    # The row lock serializes concurrent creates, so the free-position scan,
    # the note count and the database constraints cannot be raced past.
    @notebook.with_lock { @tab = create_in_free_position(attributes) }
    render :show, status: :created
  rescue ActiveRecord::StatementInvalid => e
    raise unless position_conflict?(e)

    render_tab_limit
  end

  def update
    @tab.update!(tab_params)
    render :show
  end

  # Closing a tab archives the note: the content stays and the tab slot is
  # freed. Archiving an already archived note is a no-op.
  def archive
    @notebook.with_lock do
      next if @tab.archived?

      next_active_id = @notebook.neighbour_tab_id(@tab.position) if @notebook.active_tab_id == @tab.id
      # touch: false keeps "last change" meaning the last edit of the note.
      @tab.closed_at = Time.current
      @tab.save!(touch: false)
      @notebook.update!(active_tab_id: next_active_id) if @notebook.active_tab_id == @tab.id
    end
    render_notebook
  end

  def reopen
    @notebook.with_lock { reopen_in_free_position if @tab.reload.archived? }
    render_notebook
  rescue ActiveRecord::StatementInvalid => e
    raise unless position_conflict?(e)

    render_tab_limit
  end

  # Deleting is the explicit, permanent action; the client confirms it first.
  def destroy
    @notebook.with_lock do
      next_active_id = @notebook.neighbour_tab_id(@tab.position) if @notebook.active_tab_id == @tab.id
      @tab.destroy!
      @notebook.update!(active_tab_id: next_active_id) if @notebook.active_tab_id == @tab.id
    end
    render_notebook
  end

  private

  # Every lookup starts at the signed-in user's notebook, so a note id that
  # belongs to another user resolves to 404 instead of being readable.
  def set_notebook
    @notebook = Notebook.for(current_user)
  end

  def set_tab
    @tab = @notebook.notes.find(params[:id])
  end

  def render_notebook
    @notebook.reload
    render 'api/v1/notebooks/show'
  end

  def render_tab_limit
    render json: { error: I18n.t('notebooks.tab_limit_reached') }, status: :unprocessable_entity
  end

  def reopen_in_free_position
    position = @notebook.available_position
    raise_limit_error(@tab, 'notebooks.tab_limit_reached') if position.nil?

    @tab.assign_attributes(closed_at: nil, position: position)
    @tab.save!(touch: false)
    @notebook.update!(active_tab_id: @tab.id)
  end

  def tab_attributes
    attributes = tab_params.to_h.symbolize_keys
    attributes[:title] = attributes[:title].presence || I18n.t('notebooks.default_title')
    attributes
  end

  def create_in_free_position(attributes)
    position = @notebook.available_position
    return @notebook.notes.create!(attributes.merge(position: position)) if position

    raise_limit_error(@notebook.notes.build, 'notebooks.tab_limit_reached')
  end

  def raise_limit_error(tab, key)
    tab.errors.add(:base, I18n.t(key))
    raise ActiveRecord::RecordInvalid, tab
  end

  def position_conflict?(error)
    error.cause.is_a?(PG::CheckViolation) || error.cause.is_a?(PG::UniqueViolation)
  end

  # Position is assigned by the server: accepting it on update would let a
  # client move a tab outside its notebook ordering.
  def tab_params
    params.fetch(:notebook_tab, ActionController::Parameters.new)
          .permit(:title, :content)
  end
end
