# Optional screen-lock password of the notebook. Only the BCrypt digest is
# stored; the notes themselves stay as they are (no encryption).
class AddLockDigestToNotebooks < ActiveRecord::Migration[7.1]
  def change
    add_column :notebooks, :lock_digest, :string
  end
end
