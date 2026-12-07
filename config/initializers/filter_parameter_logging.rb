# Be sure to restart your server when you modify this file.

# Configure sensitive parameters which will be filtered from the log file.
Rails.application.config.filter_parameters += [
  :password, :secret, :_key, :auth, :crypt, :salt, :certificate, :otp, :access, :private, :protected, :ssn,
  :otp_secret, :otp_code, :backup_code, :mfa_token, :otp_backup_codes,
  # Private agent notepad and notebook: their body and tab title must never
  # reach the request log, even with lograge enabled.
  :agent_notepad, :notebook, :notebook_tab, :content, :title
]

# Regex to filter all occurrences of 'token' in keys except for 'website_token'
filter_regex = /\A(?!.*\bwebsite_token\b).*token/i

# Apply the regex for filtering
Rails.application.config.filter_parameters += [filter_regex]

# Personal Outlook mailbox (OAuth callback and /api/v1/email): the authorization
# code, PKCE verifier, state and every piece of mail content or address. Exact
# names only, so unrelated params such as country_code keep being logged.
Rails.application.config.filter_parameters += [/\A(?:code|code_verifier|state|subject|body|comment|to|cc|bcc|q|cursor|search_cursor|url)\z/i]

# Personal Microsoft Teams chats (OAuth callback and /api/v1/teams): message
# text, chat topics and members, Teams ids and paging/proxy tokens (the token
# regex above already covers page_token and token). Exact names only.
Rails.application.config.filter_parameters += [/\A(?:message|messages|text|topic|members|chat_id|client_ref|graph_id)\z/i]
