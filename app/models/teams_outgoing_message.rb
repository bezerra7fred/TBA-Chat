# Outcome of one message sent from TBA-Chat to a Teams chat. The client_ref
# makes the send idempotent; the text itself is never stored, only a keyed
# digest used to recognise the message when the outcome of a send was unknown.
class TeamsOutgoingMessage < ApplicationRecord
  UUID = /\A\h{8}-\h{4}-\h{4}-\h{4}-\h{12}\z/
  DIGEST_PURPOSE = 'microsoft_teams_outgoing_digest'.freeze

  belongs_to :user
  belongs_to :teams_chat

  enum :status, { pending: 0, sent: 1, uncertain: 2, failed: 3 }

  validates :client_ref, presence: true, format: { with: UUID }, uniqueness: { scope: :user_id }
  validates :content_digest, presence: true

  # HMAC with a server key: a short text such as "ok" cannot be recovered from
  # the digest by trying candidates.
  def self.digest(text)
    OpenSSL::HMAC.hexdigest('SHA256', digest_key, normalize(text))
  end

  def self.normalize(text)
    text.to_s.gsub(/[[:space:]]+/, ' ').strip
  end

  def self.digest_key
    Rails.application.key_generator.generate_key(DIGEST_PURPOSE, 32)
  end

  def as_status_json
    {
      client_ref: client_ref,
      chat_id: teams_chat_id,
      status: status,
      message_id: graph_id,
      error_code: error_code,
      retry_at: retry_at,
      sent_at: sent_at
    }
  end
end
