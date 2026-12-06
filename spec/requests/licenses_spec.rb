require 'rails_helper'

RSpec.describe 'Public licenses page' do
  describe 'GET /licenses' do
    it 'renders the third-party notices without authentication' do
      get '/licenses'

      expect(response).to have_http_status(:ok)
      expect(response.body).to include('Licenças e créditos')
      expect(response.body).to include('Ruby gems')
      expect(response.body).to include('npm packages')
    end

    it 'keeps the Chatwoot Inc. copyright and the MIT permission notice that the license requires' do
      get '/licenses'

      expect(response.body).to include('Copyright (c) 2017-2026 Chatwoot Inc.')
      expect(response.body).to include('Permission is hereby granted, free of charge')
      expect(response.body).to include('The above copyright notice and this permission notice shall be included in')
    end

    it 'asks search engines not to index the page' do
      get '/licenses'

      expect(response.headers['X-Robots-Tag']).to eq('noindex, nofollow')
      expect(response.body).to include('<meta name="robots" content="noindex, nofollow">')
    end

    it 'lists packages and licenses without exact versions' do
      get '/licenses'

      expect(response.body).to include('| Package | License | Authors | Project |')
      expect(response.body).not_to include('| Version |')
      expect(response.body).to match(/\| `grpc` \| Apache-2\.0 \|/)
      expect(response.body).not_to match(/`grpc` \| \d/)
      expect(response.body).not_to match(/`oauth2` \| \d/)
      expect(response.body).not_to match(/`image_processing` \| \d/)
    end
  end

  describe '.public_notices' do
    it 'drops the Version column and keeps the other columns aligned' do
      markdown = <<~MARKDOWN
        # Title

        Intro that mentions versions.

        ## Ruby gems (1)

        | Package | Version | License | Authors | Project |
        | --- | --- | --- | --- | --- |
        | `grpc` | 1.72.0 | Apache-2.0 | gRPC Authors | https://grpc.io |

        ## Fonts

        Text after the table.
      MARKDOWN

      notices = LicensesController.public_notices(markdown)

      expect(notices).not_to include('Intro that mentions versions')
      expect(notices).to include('| Package | License | Authors | Project |')
      expect(notices).to include('| --- | --- | --- | --- |')
      expect(notices).to include('| `grpc` | Apache-2.0 | gRPC Authors | https://grpc.io |')
      expect(notices).not_to include('1.72.0')
      expect(notices).to include('Text after the table.')
    end
  end

  describe 'GET /licenses/:document' do
    it 'serves a bundled license text' do
      get '/licenses/MIT'

      expect(response).to have_http_status(:ok)
      expect(response.media_type).to eq('text/plain')
      expect(response.body).to include('MIT License')
      expect(response.headers['X-Robots-Tag']).to eq('noindex, nofollow')
    end

    it 'serves the same text with the .txt suffix used by the notices links' do
      get '/licenses/MIT.txt'

      expect(response).to have_http_status(:ok)
      expect(response.media_type).to eq('text/plain')
    end

    it 'returns not found for an unknown document' do
      get '/licenses/does-not-exist'

      expect(response).to have_http_status(:not_found)
    end
  end
end
