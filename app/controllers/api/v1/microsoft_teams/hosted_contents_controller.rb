# Authenticated proxy for the inline images of a Teams message. The signed token
# is bound to the current user and to one hostedContents item of a chat the user
# has; the Graph path is rebuilt from those ids, never taken from the client.
class Api::V1::MicrosoftTeams::HostedContentsController < Api::V1::MicrosoftTeams::BaseController
  def show
    connection
    chat_id, message_id, hosted_content_id = ::MicrosoftTeams::HostedContent.ids_for!(current_user, params[:token])
    raise ActiveRecord::RecordNotFound unless current_user.teams_chats.exists?(graph_id: chat_id)

    result = ::MicrosoftTeams::HostedContent.fetch(graph, chat_id, message_id, hosted_content_id)
    response.headers['Content-Security-Policy'] = "default-src 'none'; sandbox"
    response.headers['Cache-Control'] = 'private, max-age=3600'
    send_data result.body, type: result.content_type, disposition: 'inline'
  rescue ::MicrosoftTeams::HostedContent::InvalidToken, ::MicrosoftTeams::HostedContent::Unsupported
    render_not_found
  end
end
