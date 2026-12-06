json.active_tab_id @notebook.active_tab_id
json.updated_at @notebook.updated_at
json.max_tabs Notebook::MAX_TABS
json.max_content_length NotebookTab::MAX_CONTENT_LENGTH
json.max_title_length NotebookTab::MAX_TITLE_LENGTH
json.tabs @notebook.tabs, partial: 'api/v1/notebooks/tab', as: :tab
