# One tab of a user's global notebook. Tabs are independent documents with
# their own title, body, order and last modification time.
class NotebookTab < ApplicationRecord
  MAX_TITLE_LENGTH = 80
  MAX_CONTENT_LENGTH = 100_000

  belongs_to :notebook, inverse_of: :tabs

  validates :title, presence: true, length: { maximum: MAX_TITLE_LENGTH }
  validates :content, length: { maximum: MAX_CONTENT_LENGTH }
  validates :position, numericality: {
    only_integer: true,
    greater_than_or_equal_to: 0,
    less_than: Notebook::MAX_TABS
  }
  validate :notebook_tab_limit, on: :create

  before_validation :coerce_content

  private

  def coerce_content
    self.content = content.to_s
  end

  def notebook_tab_limit
    return if notebook.blank?
    return if notebook.tabs.where.not(id: id).count < Notebook::MAX_TABS

    errors.add(:base, I18n.t('notebooks.tab_limit_reached'))
  end
end
