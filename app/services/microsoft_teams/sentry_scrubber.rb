# Sentry before_send hook. Events raised while serving the personal Teams
# endpoints keep the URL path (local ids only) but lose the request body, query
# string (page and proxy tokens, OAuth code and state), cookies and headers.
module MicrosoftTeams::SentryScrubber
  PATH = %r{\A(?:/api/v1/teams(?:/|\z)|/microsoft/teams/)}

  module_function

  def call(event)
    request = event.respond_to?(:request) ? event.request : nil
    return event unless request && teams_path?(request.url)

    request.data = nil
    request.query_string = nil
    request.cookies = nil
    request.headers = {}
    event
  end

  def teams_path?(url)
    PATH.match?(URI.parse(url.to_s).path.to_s)
  rescue URI::InvalidURIError
    true
  end
end
