require 'rails_helper'

describe TbaSidebarDefault do
  let(:account) { create(:account) }
  let(:user) { create(:user, account: account, ui_settings: {}) }

  it 'renders nothing for a shell without an authenticated user' do
    expect(described_class.apply(nil)).to be_nil
  end

  it 'starts a user without any saved setting collapsed and stores the marker' do
    expect(described_class.apply(user)).to eq(56)

    expect(user.reload.ui_settings).to include(
      'sidebar_width' => 56,
      'sidebar_default_collapsed_v1' => true
    )
  end

  it 'keeps a width the user saved after the migration' do
    user.update_columns(
      ui_settings: { 'sidebar_width' => 200, 'sidebar_default_collapsed_v1' => true }
    )

    expect(described_class.apply(user)).to eq(200)
    expect(user.reload.ui_settings['sidebar_width']).to eq(200)
  end

  it 'does not touch a user who already has the marker with the collapsed width' do
    user.update_columns(
      ui_settings: { 'sidebar_width' => 56, 'sidebar_default_collapsed_v1' => true }
    )
    allow(user).to receive(:update_columns)

    expect(described_class.apply(user)).to eq(56)
    expect(user).not_to have_received(:update_columns)
  end

  it 'applies the migration only once' do
    described_class.apply(user)
    user.update_columns(ui_settings: user.ui_settings.merge('sidebar_width' => 240))

    expect(described_class.apply(user)).to eq(240)
    expect(user.reload.ui_settings['sidebar_width']).to eq(240)
  end

  it 'does not reset a width chosen before the migration reached the profile' do
    user.update_columns(ui_settings: { 'sidebar_width' => 342 })

    expect(described_class.apply(user)).to eq(342)
    expect(user.reload.ui_settings).to include(
      'sidebar_width' => 342,
      'sidebar_default_collapsed_v1' => true
    )
  end
end
