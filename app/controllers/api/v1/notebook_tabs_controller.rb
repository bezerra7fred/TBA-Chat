class Api::V1::NotebookTabsController < Api::BaseController
  include MfaEnforcementGuard

  before_action :check_user_mfa_enforcement, if: :authenticate_by_access_token?
  before_action :set_notebook
  before_action :set_tab, only: [:update, :destroy]

  def create
    attributes = tab_attributes
    @tab = nil
    # The row lock serializes concurrent creates, so the free-position scan
    # and the database constraints cannot be raced past by two requests.
    @notebook.with_lock { @tab = create_in_free_position(attributes) }
    render :show, status: :created
  rescue ActiveRecord::StatementInvalid => e
    raise unless position_conflict?(e)

    render json: { error: I18n.t('notebooks.tab_limit_reached') }, status: :unprocessable_entity
  end

  def update
    @tab.update!(tab_params)
    render :show
  end

  def destroy
    active_tab_removed = @notebook.active_tab_id == @tab.id
    @tab.destroy!
    @notebook.reload
    reset_active_tab if active_tab_removed
    render 'api/v1/notebooks/show'
  end

  private

  # Every lookup starts at the signed-in user's notebook, so a tab id that
  # belongs to another user resolves to 404 instead of being readable.
  def set_notebook
    @notebook = Notebook.for(current_user)
  end

  def set_tab
    @tab = @notebook.tabs.find(params[:id])
  end

  def reset_active_tab
    @notebook.update!(active_tab_id: @notebook.tabs.first&.id)
  end

  def tab_attributes
    attributes = tab_params.to_h.symbolize_keys
    attributes[:title] = attributes[:title].presence || I18n.t('notebooks.default_title')
    attributes
  end

  def create_in_free_position(attributes)
    position = @notebook.available_position
    return @notebook.tabs.create!(attributes.merge(position: position)) if position

    tab = @notebook.tabs.build
    tab.errors.add(:base, I18n.t('notebooks.tab_limit_reached'))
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
