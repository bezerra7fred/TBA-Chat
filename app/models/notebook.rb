# Global floating notebook of a signed-in user. It is independent from
# accounts, conversations and contact notes, and holds the user's tabs.
class Notebook < ApplicationRecord
  MAX_TABS = 20

  belongs_to :user
  belongs_to :active_tab, class_name: 'NotebookTab', optional: true
  has_many :tabs, -> { order(:position, :id) },
           class_name: 'NotebookTab', dependent: :destroy, inverse_of: :notebook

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

  def available_position
    (0...MAX_TABS).find { |position| !tabs.exists?(position: position) }
  end

  private

  def active_tab_belongs_to_the_notebook
    return if active_tab_id.blank?
    return if tabs.exists?(id: active_tab_id)

    errors.add(:active_tab, :invalid)
  end
end
