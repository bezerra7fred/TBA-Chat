# Global floating notebook of a signed-in user. It is independent from
# accounts, conversations and contact notes, and holds the user's notes: the
# open ones are the tabs, the closed ones stay archived until deleted.
class Notebook < ApplicationRecord
  MAX_TABS = 20
  MAX_NOTES = 200

  belongs_to :user
  belongs_to :active_tab, class_name: 'NotebookTab', optional: true
  has_many :notes, class_name: 'NotebookTab', dependent: :destroy, inverse_of: :notebook
  # Filtered views of the notes; :notes owns their removal.
  has_many :tabs, -> { where(closed_at: nil).order(:position, :id) },
           class_name: 'NotebookTab', dependent: nil, inverse_of: :notebook
  has_many :archived_tabs, -> { where.not(closed_at: nil).order(updated_at: :desc, id: :desc) },
           class_name: 'NotebookTab', dependent: nil, inverse_of: :notebook

  validates :user_id, uniqueness: true
  validate :active_tab_belongs_to_the_notebook

  # Two tabs opening the notebook at the same time can both miss the existing
  # row and race on the unique index. The loser reads the row the winner wrote
  # instead of returning an error.
  def self.for(user)
    find_or_create_by!(user: user)
  rescue ActiveRecord::RecordNotUnique
    find_by!(user: user)
  end

  # Archived notes keep their old position, so only open tabs take a slot.
  def available_position
    taken = tabs.pluck(:position)
    (0...MAX_TABS).find { |position| taken.exclude?(position) }
  end

  # The next open tab after the given position, else the closest one before it.
  def neighbour_tab_id(position)
    tabs.where('position > ?', position).first&.id || tabs.where(position: ...position).last&.id
  end

  private

  def active_tab_belongs_to_the_notebook
    return if active_tab_id.blank?
    return if tabs.exists?(id: active_tab_id)

    errors.add(:active_tab, :invalid)
  end
end
