# One note of a user's global notebook. An open note is a tab with its own
# title, body, order and last modification time; closing it archives the note
# (closed_at) without touching its content, and only an explicit delete
# removes it.
class NotebookTab < ApplicationRecord
  MAX_TITLE_LENGTH = 80
  MAX_CONTENT_LENGTH = 100_000
  EXCERPT_LENGTH = 120

  belongs_to :notebook, inverse_of: :notes

  validates :title, presence: true, length: { maximum: MAX_TITLE_LENGTH }
  validates :content, length: { maximum: MAX_CONTENT_LENGTH }
  validates :position, numericality: {
    only_integer: true,
    greater_than_or_equal_to: 0,
    less_than: Notebook::MAX_TABS
  }
  validate :notebook_note_limit, on: :create
  validate :notebook_tab_limit, if: :opening?

  before_validation :coerce_content

  def archived?
    closed_at.present?
  end

  def excerpt
    content.to_s.squish.truncate(EXCERPT_LENGTH)
  end

  private

  def coerce_content
    self.content = content.to_s
  end

  # A new open note, or an archived one being reopened, takes a tab slot.
  def opening?
    closed_at.nil? && (new_record? || closed_at_changed?)
  end

  def notebook_tab_limit
    return if notebook.blank?
    return if notebook.tabs.where.not(id: id).count < Notebook::MAX_TABS

    errors.add(:base, I18n.t('notebooks.tab_limit_reached'))
  end

  def notebook_note_limit
    return if notebook.blank?
    return if notebook.notes.count < Notebook::MAX_NOTES

    errors.add(:base, I18n.t('notebooks.note_limit_reached'))
  end
end
