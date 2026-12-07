# Dismisses the notice of a send that failed or whose outcome stayed uncertain.
# Pending and sent rows are kept: they still guard their client_ref.
class Api::V1::MicrosoftTeams::OutgoingMessagesController < Api::V1::MicrosoftTeams::BaseController
  def destroy
    connection
    message = current_user.teams_outgoing_messages.where(status: %i[uncertain failed]).find_by!(client_ref: params[:client_ref].to_s)
    message.destroy!
    head :no_content
  end
end
