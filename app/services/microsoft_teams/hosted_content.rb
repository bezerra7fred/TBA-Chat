# Signed, user-bound tokens for the inline images of a Teams message and the
# authenticated fetch behind the proxy. The token only carries the ids of one
# hostedContents item; the Graph path is rebuilt from them, so the proxy can
# never reach anything but /chats/{chat}/messages/{message}/hostedContents/{id}.
module MicrosoftTeams::HostedContent
  TOKEN_TTL = 1.hour
  PURPOSE = :microsoft_teams_hosted_content
  MAX_BYTES = 5.megabytes
  CONTENT_TYPES = OutlookMail::ImageProxy::CONTENT_TYPES

  class InvalidToken < StandardError; end
  class Unsupported < StandardError; end

  Result = Struct.new(:body, :content_type, keyword_init: true)

  module_function

  def token_for(user, chat_id, message_id, hosted_content_id)
    verifier.generate({ 'u' => user.id, 'c' => chat_id, 'm' => message_id, 'h' => hosted_content_id },
                      expires_in: TOKEN_TTL, purpose: PURPOSE)
  end

  # Returns [chat_id, message_id, hosted_content_id] of a token issued to this user.
  def ids_for!(user, token)
    data = verifier.verified(token.to_s, purpose: PURPOSE)
    raise InvalidToken unless data.is_a?(Hash) && data['u'] == user.id && %w[c m h].all? { |key| data[key].is_a?(String) }

    data.values_at('c', 'm', 'h')
  rescue ActiveSupport::MessageVerifier::InvalidSignature
    raise InvalidToken
  end

  # Raster images up to MAX_BYTES only.
  def fetch(graph, chat_id, message_id, hosted_content_id)
    response = graph.get_raw(MicrosoftTeams::GraphClient.hosted_content_path(chat_id, message_id, hosted_content_id))
    content_type = response.headers['content-type'].to_s.split(';').first.to_s.strip.downcase
    body = response.body.to_s
    raise Unsupported unless CONTENT_TYPES.include?(content_type) && body.bytesize <= MAX_BYTES

    Result.new(body: body, content_type: content_type)
  end

  def verifier
    Rails.application.message_verifier(PURPOSE)
  end
end
