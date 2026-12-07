# Authenticated proxy for remote images of an e-mail. The token is signed, expires
# and is bound to the current user; the fetch goes through SafeFetch (no private
# networks, raster images only, size and time limits).
class Api::V1::Email::ImagesController < Api::V1::Email::BaseController
  def show
    connection # 404 without a connection
    url = OutlookMail::ImageProxy.url_for!(current_user, params[:token])
    OutlookMail::ImageProxy.fetch(url) do |result|
      response.headers['Content-Security-Policy'] = "default-src 'none'; sandbox"
      response.headers['Cache-Control'] = 'private, max-age=3600'
      send_data result.tempfile.read, type: result.content_type, disposition: 'inline'
    end
  rescue OutlookMail::ImageProxy::InvalidToken, SafeFetch::Error
    render_not_found
  end
end
