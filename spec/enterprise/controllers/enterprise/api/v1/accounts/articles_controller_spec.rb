# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Enterprise Articles API', type: :request do
  let(:account) { create(:account) }
  let(:admin) { create(:user, :administrator, account: account) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let!(:portal) { create(:portal, name: 'test_portal', account_id: account.id) }
  let!(:category) { create(:category, name: 'category', portal: portal, account_id: account.id, locale: 'en', slug: 'category_slug') }
  let!(:article) { create(:article, category: category, portal: portal, account_id: account.id, author_id: admin.id) }

  # knowledge_base_manage no longer grants Help Center writes; only account
  # administrators can manage articles, as in the dashboard UI.
  let!(:custom_role) { create(:custom_role, account: account, permissions: ['knowledge_base_manage']) }
  let!(:agent_with_role) { create(:user) }
  let(:agent_with_role_account_user) do
    create(:account_user, user: agent_with_role, account: account, role: :agent, custom_role: custom_role)
  end

  before { agent_with_role_account_user }

  def articles_path
    "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/articles"
  end

  describe 'GET /api/v1/accounts/:account_id/portals/:portal_slug/articles' do
    it 'still allows a knowledge_base_manage custom role to read the list' do
      get articles_path, headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
    end

    it 'returns only published articles to a knowledge_base_manage custom role' do
      draft_article = create(:article, category: category, portal: portal, account_id: account.id,
                                       author_id: admin.id, status: :draft, title: 'Draft article',
                                       content: 'draft body')
      archived_article = create(:article, category: category, portal: portal, account_id: account.id,
                                          author_id: admin.id, status: :archived, title: 'Archived article')

      get articles_path, headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      payload = response.parsed_body['payload']
      expect(payload.map { |item| item['id'] }).to contain_exactly(article.id)
      expect(payload.map { |item| item['id'] }).not_to include(draft_article.id, archived_article.id)
      expect(payload.first['content']).to eq(article.content)
      expect(response.body).not_to include('draft body')
    end

    it 'returns every status to an administrator' do
      draft_article = create(:article, category: category, portal: portal, account_id: account.id,
                                       author_id: admin.id, status: :draft, title: 'Draft article',
                                       content: 'draft body')
      archived_article = create(:article, category: category, portal: portal, account_id: account.id,
                                          author_id: admin.id, status: :archived, title: 'Archived article')

      get articles_path, headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      payload = response.parsed_body['payload']
      expect(payload.map { |item| item['id'] }).to include(article.id, draft_article.id, archived_article.id)

      draft_payload = payload.find { |item| item['id'] == draft_article.id }
      expect(draft_payload['content']).to eq('draft body')
    end
  end

  describe 'GET /api/v1/accounts/:account_id/portals/:portal_slug/articles/:id' do
    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      get "#{articles_path}/#{article.id}", headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns success for an administrator' do
      get "#{articles_path}/#{article.id}", headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
    end
  end

  describe 'POST /api/v1/accounts/:account_id/portals/:portal_slug/articles' do
    let(:article_params) do
      {
        article: {
          category_id: category.id,
          title: 'New Article',
          slug: 'new-article',
          content: 'This is a new article',
          author_id: agent_with_role.id,
          status: 'draft'
        }
      }
    end

    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      expect do
        post articles_path, params: article_params, headers: agent_with_role.create_new_auth_token, as: :json
      end.not_to change(Article, :count)

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns success for an administrator' do
      post articles_path, params: article_params, headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(response.parsed_body['payload']['title']).to eq('New Article')
    end
  end

  describe 'PUT /api/v1/accounts/:account_id/portals/:portal_slug/articles/:id' do
    let(:article_params) do
      {
        article: {
          title: 'Updated Article',
          content: 'This is an updated article'
        }
      }
    end

    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      put "#{articles_path}/#{article.id}", params: article_params, headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(article.reload.title).not_to eq('Updated Article')
    end

    it 'returns success for an administrator' do
      put "#{articles_path}/#{article.id}", params: article_params, headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(response.parsed_body['payload']['title']).to eq('Updated Article')
    end
  end

  describe 'PUT /api/v1/accounts/:account_id/portals/:portal_slug/articles/:id (publishing)' do
    let!(:draft_article) do
      create(:article, category: category, portal: portal, account_id: account.id, author_id: admin.id, status: :draft)
    end
    let(:publish_params) { { article: { status: 'published' } } }

    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      put "#{articles_path}/#{draft_article.id}", params: publish_params, headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(draft_article.reload.status).to eq('draft')
    end

    it 'publishes the article for an administrator' do
      put "#{articles_path}/#{draft_article.id}", params: publish_params, headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(draft_article.reload.status).to eq('published')
    end
  end

  describe 'DELETE /api/v1/accounts/:account_id/portals/:portal_slug/articles/:id' do
    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      expect do
        delete "#{articles_path}/#{article.id}", headers: agent_with_role.create_new_auth_token, as: :json
      end.not_to change(Article, :count)

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns success for an administrator' do
      delete "#{articles_path}/#{article.id}", headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(Article.find_by(id: article.id)).to be_nil
    end
  end

  describe 'POST /api/v1/accounts/:account_id/portals/:portal_slug/articles/reorder' do
    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      post "#{articles_path}/reorder", params: { positions_hash: { article.id => 20 } },
                                       headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(article.reload.position).not_to eq(20)
    end

    it 'returns success for an administrator' do
      post "#{articles_path}/reorder", params: { positions_hash: { article.id => 20 } },
                                       headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(article.reload.position).to eq(20)
    end
  end
end
