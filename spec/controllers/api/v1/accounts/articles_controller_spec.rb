require 'rails_helper'

RSpec.describe 'Api::V1::Accounts::Articles', type: :request do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let!(:portal) { create(:portal, name: 'test_portal', account_id: account.id) }
  let!(:category) { create(:category, name: 'category', portal: portal, account_id: account.id, locale: 'en', slug: 'category_slug') }
  let!(:article) { create(:article, category: category, portal: portal, account_id: account.id, author_id: agent.id) }

  describe 'POST /api/v1/accounts/{account.id}/portals/{portal.slug}/articles' do
    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles", params: {}
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      it 'creates article' do
        article_params = {
          article: {
            category_id: category.id,
            description: 'test description',
            title: 'MyTitle',
            slug: 'my-title',
            content: 'This is my content.',
            status: :published,
            author_id: agent.id,
            position: 3
          }
        }
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
             params: article_params,
             headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload']['title']).to eql('MyTitle')
        expect(json_response['payload']['status']).to eql('published')
        expect(json_response['payload']['position']).to be(3)
      end

      it 'rejects a cross-account author without exposing their details' do
        foreign_user = create(:user, account: create(:account), role: :agent)
        article_params = {
          article: {
            category_id: category.id,
            title: 'MyTitle',
            slug: 'my-title',
            content: 'This is my content.',
            status: :published,
            author_id: foreign_user.id
          }
        }
        expect do
          post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
               params: article_params,
               headers: admin.create_new_auth_token
        end.not_to(change { portal.articles.count })

        expect(response).to have_http_status(:unprocessable_entity)
        expect(response.parsed_body).to eq('error' => 'Invalid author ID')
        expect(response.body).not_to include(foreign_user.email)
      end

      it 'rejects a malformed author_id without raising' do
        [%w[3 4], ' 3 ', '3abc'].each do |bad_author_id|
          post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
               params: { article: { title: 'MyTitle', slug: 'my-title', content: 'This is my content.', author_id: bad_author_id } },
               headers: admin.create_new_auth_token,
               as: :json

          expect(response).to have_http_status(:unprocessable_entity)
          expect(response.parsed_body).to eq('error' => 'Invalid author ID')
        end
      end

      it 'creates article even if category is not provided' do
        article_params = {
          article: {
            category_id: nil,
            description: 'test description',
            title: 'MyTitle',
            slug: 'my-title',
            content: 'This is my content.',
            status: :published,
            author_id: agent.id,
            position: 3
          }
        }
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
             params: article_params,
             headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload']['title']).to eql('MyTitle')
        expect(json_response['payload']['status']).to eql('published')
        expect(json_response['payload']['position']).to be(3)
      end

      it 'creates article as draft when status is not provided' do
        article_params = {
          article: {
            category_id: category.id,
            description: 'test description',
            title: 'DraftTitle',
            slug: 'draft-title',
            content: 'This is my draft content.',
            author_id: agent.id
          }
        }
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
             params: article_params,
             headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload']['title']).to eql('DraftTitle')
        expect(json_response['payload']['status']).to eql('draft')
      end

      it 'associate to the root article' do
        root_article = create(:article, category: category, slug: 'root-article', portal: portal, account_id: account.id, author_id: agent.id,
                                        associated_article_id: nil)
        parent_article = create(:article, category: category, slug: 'parent-article', portal: portal, account_id: account.id, author_id: agent.id,
                                          associated_article_id: root_article.id)

        article_params = {
          article: {
            category_id: category.id,
            description: 'test description',
            title: 'MyTitle',
            slug: 'MyTitle',
            content: 'This is my content.',
            status: :published,
            author_id: agent.id,
            associated_article_id: parent_article.id
          }
        }
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
             params: article_params,
             headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload']['title']).to eql('MyTitle')

        category = Article.find(json_response['payload']['id'])
        expect(category.associated_article_id).to eql(root_article.id)
      end

      it 'associate to the current parent article' do
        parent_article = create(:article, category: category, portal: portal, account_id: account.id, author_id: agent.id, associated_article_id: nil)

        article_params = {
          article: {
            category_id: category.id,
            description: 'test description',
            title: 'MyTitle',
            slug: 'MyTitle',
            content: 'This is my content.',
            status: :published,
            author_id: agent.id,
            associated_article_id: parent_article.id
          }
        }
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
             params: article_params,
             headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload']['title']).to eql('MyTitle')

        category = Article.find(json_response['payload']['id'])
        expect(category.associated_article_id).to eql(parent_article.id)
      end

      it 'rejects associating an article from another account' do
        other_account = create(:account)
        other_portal = create(:portal, account: other_account)
        foreign_article = create(:article, account: other_account, portal: other_portal, title: 'Foreign root')

        expect do
          post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
               params: {
                 article: {
                   category_id: category.id,
                   title: 'MyTitle',
                   slug: 'MyTitle',
                   content: 'This is my content.',
                   status: :published,
                   author_id: agent.id,
                   associated_article_id: foreign_article.id
                 }
               },
               headers: admin.create_new_auth_token
        end.not_to change(Article, :count)

        expect(response).to have_http_status(:unprocessable_entity)
        expect(response.body).not_to include(foreign_article.title)
      end
    end
  end

  describe 'PUT /api/v1/accounts/{account.id}/portals/{portal.slug}/articles/{article.id}' do
    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}", params: {}
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      it 'updates article' do
        article_params = {
          article: {
            title: 'MyTitle2',
            status: 'published',
            description: 'test_description',
            position: 5
          }
        }

        expect(article.title).not_to eql(article_params[:article][:title])

        put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
            params: article_params,
            headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload']['title']).to eql(article_params[:article][:title])
        expect(json_response['payload']['status']).to eql(article_params[:article][:status])
        expect(json_response['payload']['position']).to eql(article_params[:article][:position])
      end

      it 'ignores a cross-account author while updating other attributes' do
        foreign_user = create(:user, account: create(:account), role: :agent)

        put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
            params: { article: { title: 'Updated title', author_id: foreign_user.id } },
            headers: admin.create_new_auth_token

        expect(response).to have_http_status(:success)
        expect(response.parsed_body.dig('payload', 'title')).to eq('Updated title')
        expect(response.parsed_body.dig('payload', 'author', 'id')).to eq(agent.id)
        expect(response.body).not_to include(foreign_user.email)
        expect(article.reload.author_id).to eq(agent.id)
      end

      it 'rejects reassigning to an article from another portal' do
        other_portal = create(:portal, account: account)
        foreign_article = create(:article, account: account, portal: other_portal, author: create(:user, account: account))

        put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
            params: { article: { associated_article_id: foreign_article.id } },
            headers: admin.create_new_auth_token

        expect(response).to have_http_status(:unprocessable_entity)
        expect(response.body).to include('Associated article')
        expect(article.reload.associated_article_id).to be_nil
      end

      it 'allows editing an article whose author is no longer an account member' do
        foreign_user = create(:user, account: create(:account), role: :agent)
        article.update!(author_id: foreign_user.id)

        put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
            params: { article: { title: 'Updated title', author_id: foreign_user.id } },
            headers: admin.create_new_auth_token

        expect(response).to have_http_status(:success)
        expect(article.reload.title).to eq('Updated title')
      end

      it 'stages draft-only fields without bumping updated_at' do
        expect do
          put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
              params: { article: { draft_title: 'Draft title', draft_content: 'Draft body' } },
              headers: admin.create_new_auth_token
        end.not_to(change { article.reload.updated_at })

        expect(response).to have_http_status(:success)
        expect(article.draft_title).to eq('Draft title')
        expect(article.draft_content).to eq('Draft body')
      end

      it 'rejects an over-length draft without persisting it' do
        expect do
          put "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
              params: { article: { draft_content: 'a' * 20_001 } },
              headers: admin.create_new_auth_token
        end.not_to(change { article.reload.draft_content })

        expect(response).to have_http_status(:unprocessable_entity)
        expect(response.parsed_body['message']).to include('too long')
      end
    end
  end

  describe 'DELETE /api/v1/accounts/{account.id}/portals/{portal.slug}/articles/{article.id}' do
    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        delete "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}", params: {}
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      it 'deletes category' do
        delete "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
               headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        deleted_article = Article.find_by(id: article.id)
        expect(deleted_article).to be_nil
      end
    end
  end

  describe 'POST /api/v1/accounts/{account.id}/portals/{portal.slug}/articles/reorder' do
    let!(:article_2) do
      create(:article, category: category, portal: portal, account_id: account.id, author_id: agent.id, position: 20)
    end
    let(:positions_hash) do
      {
        article.id => 20,
        article_2.id => 10
      }
    end

    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/reorder",
             params: { positions_hash: positions_hash }
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      it 'reorders articles' do
        post "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/reorder",
             params: { positions_hash: positions_hash },
             headers: admin.create_new_auth_token

        expect(response).to have_http_status(:success)
        expect(article.reload.position).to eq(20)
        expect(article_2.reload.position).to eq(10)
      end
    end
  end

  describe 'GET /api/v1/accounts/{account.id}/portals/{portal.slug}/articles' do
    context 'when it is an unauthenticated user' do
      it 'returns unauthorized' do
        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles"
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when it is an authenticated user' do
      it 'get all articles' do
        article2 = create(:article, account_id: account.id, portal: portal, category: category, author_id: agent.id)
        expect(article2.id).not_to be_nil

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: admin.create_new_auth_token,
            params: {}
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload'].count).to be 2
      end

      it 'get all articles with uncategorized articles' do
        article2 = create(:article, account_id: account.id, portal: portal, category: nil, locale: 'en', author_id: agent.id)
        expect(article2.id).not_to be_nil

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: admin.create_new_auth_token,
            params: {}
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload'].count).to be 2
        expect(json_response['payload'][0]['id']).to eq article2.id
        expect(json_response['payload'][0]['category']['id']).to be_nil
      end

      it 'get all articles with searched params' do
        article2 = create(:article, account_id: account.id, portal: portal, category: category, author_id: agent.id)
        expect(article2.id).not_to be_nil

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: admin.create_new_auth_token,
            params: { category_slug: category.slug }
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload'].count).to be 2
      end

      it 'get all articles with searched text query' do
        article2 = create(:article,
                          account_id: account.id,
                          portal: portal,
                          category: category,
                          author_id: agent.id,
                          content: 'this is some test and funny content')
        expect(article2.id).not_to be_nil

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: admin.create_new_auth_token,
            params: { query: 'funny' }
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body
        expect(json_response['payload'].count).to be 1
        expect(json_response['meta']['all_articles_count']).to be 2
        expect(json_response['meta']['articles_count']).to be 1
        expect(json_response['meta']['mine_articles_count']).to be 0
      end

      it 'returns only published articles to a regular member' do
        published_article = create(:article, account_id: account.id, portal: portal, author_id: agent.id,
                                             status: :published, title: 'Published article',
                                             draft_content: 'pending draft copy')
        draft_article = create(:article, account_id: account.id, portal: portal, author_id: agent.id,
                                         status: :draft, title: 'Draft article', content: 'draft body')
        archived_article = create(:article, account_id: account.id, portal: portal, author_id: agent.id,
                                            status: :archived, title: 'Archived article')

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: agent.create_new_auth_token

        expect(response).to have_http_status(:success)
        payload = response.parsed_body['payload']
        expect(payload.map { |item| item['id'] }).to contain_exactly(article.id, published_article.id)
        expect(payload.map { |item| item['id'] }).not_to include(draft_article.id, archived_article.id)
        expect(response.body).not_to include('draft body')
        expect(response.body).not_to include('pending draft copy')
        expect(response.parsed_body['meta']['draft_articles_count']).to eq(0)
        expect(response.parsed_body['meta']['archived_articles_count']).to eq(0)
      end

      it 'does not leak articles from another account to a regular member' do
        other_account = create(:account)
        other_portal = create(:portal, account: other_account)
        other_author = create(:user, account: other_account)
        other_article = create(:article, account: other_account, portal: other_portal, author: other_author,
                                         title: 'Foreign article')

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: agent.create_new_auth_token

        expect(response).to have_http_status(:success)
        expect(response.parsed_body['payload'].map { |item| item['id'] }).not_to include(other_article.id)
      end

      it 'returns published, draft and archived articles to an administrator' do
        published_article = create(:article, account_id: account.id, portal: portal, author_id: agent.id,
                                             status: :published, title: 'Published article')
        draft_article = create(:article, account_id: account.id, portal: portal, author_id: agent.id,
                                         status: :draft, title: 'Draft article',
                                         content: 'draft body', draft_content: 'draft copy')
        archived_article = create(:article, account_id: account.id, portal: portal, author_id: agent.id,
                                            status: :archived, title: 'Archived article')

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles",
            headers: admin.create_new_auth_token

        expect(response).to have_http_status(:success)
        payload = response.parsed_body['payload']
        expect(payload.map { |item| item['id'] }).to include(article.id, published_article.id, draft_article.id, archived_article.id)

        draft_payload = payload.find { |item| item['id'] == draft_article.id }
        expect(draft_payload['status']).to eq('draft')
        expect(draft_payload['content']).to eq('draft body')
        expect(draft_payload['draft_content']).to eq('draft copy')
      end
    end

    describe 'GET /api/v1/accounts/{account.id}/portals/{portal.slug}/articles/{article.id}' do
      it 'does not expose associated articles from another account' do
        foreign_account = create(:account)
        foreign_portal = create(:portal, account: foreign_account)
        foreign_article = create(:article, account: foreign_account, portal: foreign_portal,
                                           title: 'Foreign title', content: 'foreign secret body')
        # Simula linha legada: a validacao nova impede que isso seja gravado pela aplicacao.
        foreign_article.update_column(:associated_article_id, article.id) # rubocop:disable Rails/SkipsModelValidations

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
            headers: admin.create_new_auth_token

        expect(response).to have_http_status(:success)
        expect(response.body).not_to include('foreign secret body')
        expect(response.body).not_to include('Foreign title')
      end

      it 'get article' do
        article2 = create(:article, account_id: account.id, portal: portal, category: category, author_id: agent.id)
        expect(article2.id).not_to be_nil

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article2.id}",
            headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body

        expect(json_response['payload']['title']).to eq(article2.title)
        expect(json_response['payload']['id']).to eq(article2.id)
      end

      it 'does not expose an author who is not a member of the account' do
        foreign_user = create(:user, account: create(:account), role: :agent)
        article.update!(author_id: foreign_user.id)

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{article.id}",
            headers: admin.create_new_auth_token

        expect(response).to have_http_status(:success)
        expect(response.parsed_body['payload']).not_to have_key('author')
        expect(response.body).not_to include(foreign_user.email)
      end

      it 'get associated articles' do
        root_article = create(:article, category: category, portal: portal, account_id: account.id, author_id: agent.id, associated_article_id: nil)
        child_article_1 = create(:article, slug: 'child-1', category: category, portal: portal, account_id: account.id, author_id: agent.id,
                                           associated_article_id: root_article.id)
        child_article_2 = create(:article, slug: 'child-2', category: category, portal: portal, account_id: account.id, author_id: agent.id,
                                           associated_article_id: root_article.id)

        get "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles/#{root_article.id}",
            headers: admin.create_new_auth_token
        expect(response).to have_http_status(:success)
        json_response = response.parsed_body

        expect(json_response['payload']['associated_articles'].length).to eq(2)
        associated_articles_ids = json_response['payload']['associated_articles'].pluck('id')
        expect(associated_articles_ids).to contain_exactly(child_article_1.id, child_article_2.id)
        expect(json_response['payload']['id']).to eq(root_article.id)
      end
    end
  end
end
