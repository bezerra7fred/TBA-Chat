# Downloads one file attachment on demand, only after its metadata proves it is a
# file attachment within the size limit. Unknown types are served as octet-stream.
class Api::V1::Email::AttachmentsController < Api::V1::Email::BaseController
  MAX_SIZE = 25.megabytes
  FILE_TYPE = '#microsoft.graph.fileAttachment'.freeze
  ALLOWED_TYPES = %w[
    application/pdf image/png image/jpeg image/gif image/webp text/plain text/csv
    application/msword application/vnd.openxmlformats-officedocument.wordprocessingml.document
    application/vnd.ms-excel application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
    application/vnd.ms-powerpoint application/vnd.openxmlformats-officedocument.presentationml.presentation
    application/vnd.oasis.opendocument.text application/vnd.oasis.opendocument.spreadsheet
    application/zip message/rfc822
  ].freeze

  def show
    message_id = OutlookMail::GraphClient.valid_id!(params[:message_id])
    attachment_id = OutlookMail::GraphClient.valid_id!(params[:id])
    path = "/me/messages/#{message_id}/attachments/#{attachment_id}"
    meta = graph.get(path, query: { '$select' => 'id,name,contentType,size' })
    raise OutlookMail::GraphClient::NotFound, 404 unless meta['@odata.type'] == FILE_TYPE
    return render json: { error: 'too_large' }, status: :content_too_large if meta['size'].to_i > MAX_SIZE

    body = graph.get_raw("#{path}/$value").body.to_s
    return render json: { error: 'too_large' }, status: :content_too_large if body.bytesize > MAX_SIZE

    send_attachment(body, meta['name'])
  end

  private

  def send_attachment(body, name)
    filename = ActiveStorage::Filename.new(name.to_s.presence || 'attachment').sanitized.first(200)
    detected = Marcel::MimeType.for(StringIO.new(body), name: filename)
    response.headers['Content-Security-Policy'] = "default-src 'none'; sandbox"
    response.headers['Cache-Control'] = 'private, no-store'
    send_data body, filename: filename, type: ALLOWED_TYPES.include?(detected) ? detected : 'application/octet-stream',
                    disposition: 'attachment'
  end
end
