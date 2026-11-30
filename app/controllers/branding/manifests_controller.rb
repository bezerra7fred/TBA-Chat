class Branding::ManifestsController < ActionController::Base # rubocop:disable Rails/ApplicationController
  # Serves /manifest.json from config/tba_branding.yml so the TBA identity is
  # never maintained by hand in an upstream static file.
  def show
    response.headers['Cache-Control'] = 'public, max-age=3600'
    render json: TbaBranding.manifest, content_type: 'application/manifest+json'
  end
end
