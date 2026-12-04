import {
  SIDEBAR_FIT_SLACK,
  computeSidebarFit,
  measureConversationTabs,
  resolveMaxWidth,
} from '../sidebarTabsFit';

describe('computeSidebarFit', () => {
  const base = {
    currentWidth: 240,
    tabsClientWidth: 216,
    minWidth: 56,
    maxWidth: 320,
  };

  it('adds only the tab bar growth to the current sidebar width', () => {
    const result = computeSidebarFit({
      ...base,
      tabsContentWidth: 240,
    });

    // 24px of sidebar chrome + 240px of tabs + 2px of slack.
    expect(result.required).toBe(266);
    expect(result.width).toBe(266);
    expect(result.limitedByMax).toBe(false);
    expect(result.limitedByMin).toBe(false);
  });

  it('never shrinks below the panel minimum', () => {
    const result = computeSidebarFit({
      ...base,
      currentWidth: 56,
      tabsClientWidth: 32,
      tabsContentWidth: 100,
    });

    expect(result.required).toBe(126);
    expect(result.width).toBe(126);
    expect(result.limitedByMin).toBe(false);
  });

  it('reports when the minimum itself is wider than the tabs need', () => {
    const result = computeSidebarFit({
      ...base,
      currentWidth: 200,
      tabsClientWidth: 176,
      tabsContentWidth: 10,
    });

    expect(result.required).toBe(36);
    expect(result.width).toBe(56);
    expect(result.limitedByMin).toBe(true);
  });

  it('caps at the panel maximum and says so', () => {
    const result = computeSidebarFit({
      ...base,
      tabsContentWidth: 520,
    });

    expect(result.required).toBe(546);
    expect(result.width).toBe(320);
    expect(result.limitedByMax).toBe(true);
  });

  it('uses the documented slack by default', () => {
    expect(SIDEBAR_FIT_SLACK).toBe(2);
    expect(computeSidebarFit({ ...base, tabsContentWidth: 240 }).required).toBe(
      266
    );
  });
});

describe('resolveMaxWidth', () => {
  it('keeps the panel maximum when the window is wide', () => {
    expect(resolveMaxWidth({ panelMaxWidth: 640, availableWidth: 1400 })).toBe(
      640
    );
  });

  it('leaves room for the chat panel in a narrower window', () => {
    expect(resolveMaxWidth({ panelMaxWidth: 640, availableWidth: 900 })).toBe(
      420
    );
  });

  it('returns zero when the window cannot hold the minimum chat width', () => {
    expect(resolveMaxWidth({ panelMaxWidth: 640, availableWidth: 300 })).toBe(
      0
    );
  });
});

describe('measureConversationTabs', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns null when the tab bar is not rendered', () => {
    expect(measureConversationTabs()).toBeNull();
  });

  it('returns null when the tab bar has no list', () => {
    document.body.innerHTML = '<div data-conversation-tabs></div>';
    expect(measureConversationTabs()).toBeNull();
  });

  it('restores the inline styles it touches while measuring', () => {
    document.body.innerHTML = `
      <div data-conversation-tabs style="padding: 0 12px">
        <ul style="width: 100%; max-width: 100px"><li>Minhas (24)</li></ul>
      </div>
    `;

    measureConversationTabs();

    const list = document.querySelector('ul');
    expect(list.style.width).toBe('100%');
    expect(list.style.maxWidth).toBe('100px');
  });
});
