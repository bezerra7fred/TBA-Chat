require 'rails_helper'
require Rails.root.join('db/migrate/20261206160000_add_closed_at_to_notebook_tabs')

RSpec.describe AddClosedAtToNotebookTabs, type: :model do
  let(:notebook) { create(:notebook) }
  let(:connection) { ActiveRecord::Base.connection }

  def open_position_index
    connection.indexes(:notebook_tabs).find { |index| index.name == described_class::OPEN_POSITION_INDEX }
  end

  def reset_columns
    NotebookTab.reset_column_information
  end

  after { reset_columns }

  it 'keeps the existing open tabs and makes position unique only among open tabs' do
    first = create(:notebook_tab, notebook: notebook, position: 0, content: 'Primeira')
    second = create(:notebook_tab, notebook: notebook, position: 1, content: 'Segunda')

    described_class.new.down
    reset_columns
    expect(connection.column_exists?(:notebook_tabs, :closed_at)).to be(false)

    described_class.new.up
    reset_columns

    expect(NotebookTab.where(id: [first.id, second.id]).pluck(:content, :closed_at))
      .to contain_exactly(['Primeira', nil], ['Segunda', nil])
    expect(open_position_index).to have_attributes(unique: true, where: '(closed_at IS NULL)')
    expect(connection.index_name_exists?(:notebook_tabs, described_class::FULL_POSITION_INDEX)).to be(false)
  end

  it 'is a no-op when it runs again' do
    expect { described_class.new.up }.not_to raise_error
    expect(open_position_index).to be_present
  end

  it 'lets an archived note share a position with an open tab but not two open tabs' do
    create(:notebook_tab, notebook: notebook, position: 0, closed_at: Time.current)
    create(:notebook_tab, notebook: notebook, position: 0)

    expect { create(:notebook_tab, notebook: notebook, position: 0) }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it 'refuses to roll back while archived notes exist' do
    create(:notebook_tab, notebook: notebook, position: 0, closed_at: Time.current)

    expect { described_class.new.down }.to raise_error(ActiveRecord::IrreversibleMigration)
    expect(connection.column_exists?(:notebook_tabs, :closed_at)).to be(true)
  end
end
