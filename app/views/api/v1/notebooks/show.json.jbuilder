json.locked false
json.password_protected @notebook.locked?
json.active_tab_id @notebook.active_tab_id
json.updated_at @notebook.updated_at
json.max_tabs Notebook::MAX_TABS
json.max_notes Notebook::MAX_NOTES
json.max_content_length NotebookTab::MAX_CONTENT_LENGTH
json.max_title_length NotebookTab::MAX_TITLE_LENGTH
json.tabs @notebook.tabs, partial: 'api/v1/notebooks/tab', as: :tab
# The list carries only a short excerpt: reading 200 full notes to draw a file
# list would ship up to 20 MB, so the database cuts the body first.
json.archived_tabs @notebook.archived_tabs.select(:id, :title, :updated_at, :closed_at,
                                                  'LEFT(content, 400) AS content') do |tab|
  json.id tab.id
  json.title tab.title
  json.updated_at tab.updated_at
  json.closed_at tab.closed_at
  json.excerpt tab.excerpt
end
