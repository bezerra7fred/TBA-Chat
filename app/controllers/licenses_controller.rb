# Public page with the third-party notices and the full license texts.
# Inherits from ActionController::Base so it needs no account, session, or
# locale setup, like HealthController.
class LicensesController < ActionController::Base # rubocop:disable Rails/ApplicationController
  LICENSES_ROOT = Rails.root.join('licenses')
  DOCUMENTS = Dir[LICENSES_ROOT.join('*.txt')].map { |path| File.basename(path, '.txt') }.sort.freeze

  layout false

  def show
    @notices = Rails.root.join('THIRD_PARTY_NOTICES.md').read
    @documents = DOCUMENTS
  end

  def document
    name = params[:document].delete_suffix('.txt')
    return head :not_found unless DOCUMENTS.include?(name)

    send_file LICENSES_ROOT.join("#{name}.txt"),
              type: 'text/plain; charset=utf-8',
              disposition: 'inline'
  end
end
