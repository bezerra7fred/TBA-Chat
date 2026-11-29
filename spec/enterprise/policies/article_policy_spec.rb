# frozen_string_literal: true

require 'rails_helper'

# knowledge_base_manage is a read-only custom role permission. Help Center
# article writes stay administrator-only, matching the dashboard UI that hides
# the section for every other role.
RSpec.describe ArticlePolicy, type: :policy do
  subject(:article_policy) { described_class }

  let(:account) { create(:account) }
  let(:administrator) { create(:user, :administrator, account: account) }
  let(:agent) { create(:user, account: account) }
  let(:portal) { create(:portal, account: account) }
  let(:article) { create(:article, account: account, portal: portal, author: administrator) }

  let(:custom_role) { create(:custom_role, account: account, permissions: ['knowledge_base_manage']) }
  let(:knowledge_base_agent) { create(:user) }
  let(:knowledge_base_account_user) do
    create(:account_user, user: knowledge_base_agent, account: account, role: :agent, custom_role: custom_role)
  end

  let(:administrator_context) do
    { user: administrator, account: account, account_user: account.account_users.find_by(user: administrator) }
  end
  let(:agent_context) do
    { user: agent, account: account, account_user: account.account_users.find_by(user: agent) }
  end
  let(:knowledge_base_context) do
    { user: knowledge_base_agent, account: account, account_user: knowledge_base_account_user }
  end

  permissions :index? do
    it 'permits any account user to read the article list' do
      expect(article_policy).to permit(agent_context, article)
      expect(article_policy).to permit(knowledge_base_context, article)
    end
  end

  permissions :update?, :show?, :edit?, :create?, :destroy?, :reorder? do
    it 'permits an account administrator' do
      expect(article_policy).to permit(administrator_context, article)
    end

    it 'does not let knowledge_base_manage grant write access' do
      expect(article_policy).not_to permit(knowledge_base_context, article)
    end

    it 'does not permit a regular agent' do
      expect(article_policy).not_to permit(agent_context, article)
    end
  end

  permissions :view_unpublished? do
    it 'permits an account administrator' do
      expect(article_policy).to permit(administrator_context, article)
    end

    it 'does not let knowledge_base_manage read unpublished articles' do
      expect(article_policy).not_to permit(knowledge_base_context, article)
    end

    it 'does not permit a regular agent' do
      expect(article_policy).not_to permit(agent_context, article)
    end
  end
end
