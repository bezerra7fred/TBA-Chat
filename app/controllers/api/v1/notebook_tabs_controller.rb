class Api::V1::NotebookTabsController < Api::BaseController
  before_action :set_notebook
  before_action :set_tab, only: [:update, :destroy]

  def create
    attributes = tab_params.to_h.symbolize_keys
    attributes[:title] = attributes[:title].presence || I18n.t('notebooks.default_title')
    @tab = @notebook.tabs.create!(attributes.merge(position: @notebook.next_position))
    render :show, status: :created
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

  def tab_params
    params.fetch(:notebook_tab, ActionController::Parameters.new)
          .permit(:title, :content, :position)
  end
end
