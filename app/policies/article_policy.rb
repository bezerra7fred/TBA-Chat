class ArticlePolicy < ApplicationPolicy
  def index?
    @account.users.include?(@user)
  end

  # Members only read published articles; account administrators can review
  # drafts and archived content.
  def view_unpublished?
    @account_user&.administrator? || false
  end

  def update?
    @account_user.administrator?
  end

  def show?
    @account_user.administrator?
  end

  def edit?
    @account_user.administrator?
  end

  def create?
    @account_user.administrator?
  end

  def destroy?
    @account_user.administrator?
  end

  def reorder?
    @account_user.administrator?
  end
end

ArticlePolicy.prepend_mod_with('ArticlePolicy')
