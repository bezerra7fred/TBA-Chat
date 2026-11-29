module Enterprise::PortalPolicy
  # Portal management follows the administrator-only core policy.
  def update?
    super
  end

  def edit?
    super
  end

  def logo?
    super
  end
end
