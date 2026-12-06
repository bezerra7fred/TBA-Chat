require 'rails_helper'

RSpec.describe NotebookTab, type: :model do
  let(:notebook) { create(:notebook) }

  it 'is valid with a title and content' do
    expect(build(:notebook_tab, notebook: notebook)).to be_valid
  end

  it 'requires a title' do
    expect(build(:notebook_tab, notebook: notebook, title: '')).not_to be_valid
  end

  it 'limits the title length' do
    tab = build(:notebook_tab, notebook: notebook, title: 'a' * (described_class::MAX_TITLE_LENGTH + 1))

    expect(tab).not_to be_valid
    expect(tab.errors[:title]).to be_present
  end

  it 'limits the content length' do
    tab = build(:notebook_tab, notebook: notebook, content: 'a' * (described_class::MAX_CONTENT_LENGTH + 1))

    expect(tab).not_to be_valid
    expect(tab.errors[:content]).to be_present
  end

  it 'rejects a negative position' do
    expect(build(:notebook_tab, notebook: notebook, position: -1)).not_to be_valid
  end

  it 'refuses a tab beyond the notebook limit' do
    Notebook::MAX_TABS.times { |index| create(:notebook_tab, notebook: notebook, position: index) }
    extra_tab = build(:notebook_tab, notebook: notebook)

    expect(extra_tab).not_to be_valid
    expect(extra_tab.errors[:base]).to include(I18n.t('notebooks.tab_limit_reached'))
  end
end
