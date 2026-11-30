# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Enterprise Categories API', type: :request do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let!(:portal) { create(:portal, name: 'test_portal', account_id: account.id, config: { allowed_locales: %w[en es] }) }
  let!(:category) { create(:category, name: 'category', portal: portal, account_id: account.id, slug: 'category_slug', position: 1) }

  # knowledge_base_manage no longer grants Help Center writes; only account
  # administrators can manage categories, as in the dashboard UI.
  let!(:custom_role) { create(:custom_role, account: account, permissions: ['knowledge_base_manage']) }
  let!(:agent_with_role) { create(:user) }
  let(:agent_with_role_account_user) do
    create(:account_user, user: agent_with_role, account: account, role: :agent, custom_role: custom_role)
  end

  before { agent_with_role_account_user }

  def categories_path
    "/api/v1/accounts/#{account.id}/portals/#{portal.slug}/categories"
  end

  describe 'GET /api/v1/accounts/:account_id/portals/:portal_slug/categories' do
    it 'still allows a knowledge_base_manage custom role to read the list' do
      get categories_path, headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
    end
  end

  describe 'GET /api/v1/accounts/:account_id/portals/:portal_slug/categories/:id' do
    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      get "#{categories_path}/#{category.id}", headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns success for an administrator' do
      get "#{categories_path}/#{category.id}", headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(response.parsed_body['payload']['name']).to eq('category')
    end
  end

  describe 'POST /api/v1/accounts/:account_id/portals/:portal_slug/categories' do
    let(:category_params) do
      {
        category: {
          name: 'New Category',
          slug: 'new-category',
          locale: 'en',
          description: 'This is a new category'
        }
      }
    end

    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      expect do
        post categories_path, params: category_params, headers: agent_with_role.create_new_auth_token, as: :json
      end.not_to change(Category, :count)

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns success for an administrator' do
      post categories_path, params: category_params, headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(response.parsed_body['payload']['name']).to eq('New Category')
    end
  end

  describe 'PUT /api/v1/accounts/:account_id/portals/:portal_slug/categories/:id' do
    let(:category_params) do
      {
        category: {
          name: 'Updated Category',
          description: 'This is an updated category'
        }
      }
    end

    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      put "#{categories_path}/#{category.id}", params: category_params, headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(category.reload.name).not_to eq('Updated Category')
    end

    it 'returns success for an administrator' do
      put "#{categories_path}/#{category.id}", params: category_params, headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(response.parsed_body['payload']['name']).to eq('Updated Category')
    end
  end

  describe 'DELETE /api/v1/accounts/:account_id/portals/:portal_slug/categories/:id' do
    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      expect do
        delete "#{categories_path}/#{category.id}", headers: agent_with_role.create_new_auth_token, as: :json
      end.not_to change(Category, :count)

      expect(response).to have_http_status(:unauthorized)
    end

    it 'returns success for an administrator' do
      delete "#{categories_path}/#{category.id}", headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(Category.find_by(id: category.id)).to be_nil
    end
  end

  describe 'POST /api/v1/accounts/:account_id/portals/:portal_slug/categories/reorder' do
    it 'returns unauthorized for agents with knowledge_base_manage permission' do
      post "#{categories_path}/reorder", params: { positions_hash: { category.id => 20 } },
                                         headers: agent_with_role.create_new_auth_token, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(category.reload.position).not_to eq(20)
    end

    it 'returns success for an administrator' do
      post "#{categories_path}/reorder", params: { positions_hash: { category.id => 20 } },
                                         headers: admin.create_new_auth_token, as: :json

      expect(response).to have_http_status(:success)
      expect(category.reload.position).to eq(20)
    end

    it 'returns not found for invalid portal slug' do
      post "/api/v1/accounts/#{account.id}/portals/invalid-portal-slug/categories/reorder",
           params: { positions_hash: { category.id => 20 } },
           headers: admin.create_new_auth_token,
           as: :json

      expect(response).to have_http_status(:not_found)
    end
  end
end
