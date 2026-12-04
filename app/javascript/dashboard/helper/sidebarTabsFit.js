// Fits the conversation sidebar to the width its tab bar needs.
//
// The sidebar width includes everything around the tabs (the panel padding,
// the folder row and the scrollbar), so the calculation anchors on the
// difference between the current sidebar and the current tab container instead
// of modelling those pieces. The tab list is measured with `max-content`,
// which reflects the real layout at the current zoom and language.

// Flex layout rounds subpixel widths; two pixels avoid a one-pixel overflow
// that would bring the scroll arrows back.
export const SIDEBAR_FIT_SLACK = 2;

// The chat panel keeps at least this much room on desktop, so a very wide tab
// strip can never push the conversation out of the window.
export const MIN_CHAT_PANEL_WIDTH = 480;

const TABS_SELECTOR = '[data-conversation-tabs]';

// Ceiling for the fitted width: the panel maximum, reduced by the room the chat
// panel still needs inside the window. Returns 0 when the window is too narrow,
// which makes the caller fall back to the panel minimum.
export const resolveMaxWidth = ({
  panelMaxWidth,
  availableWidth,
  minChatWidth = MIN_CHAT_PANEL_WIDTH,
}) => {
  if (!availableWidth || availableWidth <= 0) return panelMaxWidth;
  return Math.min(panelMaxWidth, Math.max(0, availableWidth - minChatWidth));
};

export const computeSidebarFit = ({
  currentWidth,
  tabsClientWidth,
  tabsContentWidth,
  minWidth,
  maxWidth,
  slack = SIDEBAR_FIT_SLACK,
}) => {
  const sidebarChrome = Math.max(0, currentWidth - tabsClientWidth);
  const required = Math.ceil(sidebarChrome + tabsContentWidth + slack);

  return {
    width: Math.min(maxWidth, Math.max(minWidth, required)),
    required,
    limitedByMin: required < minWidth,
    limitedByMax: required > maxWidth,
  };
};

const horizontalPadding = element => {
  const style = window.getComputedStyle(element);
  return (
    (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
  );
};

// Reads the natural width of the visible tab strip. Returns null when the tab
// bar is not on screen, which happens while a custom view is applied.
export const measureConversationTabs = (root = document) => {
  const container = root.querySelector(TABS_SELECTOR);
  if (!container) return null;

  const list = container.querySelector('ul');
  if (!list) return null;

  const previousWidth = list.style.width;
  const previousMaxWidth = list.style.maxWidth;

  list.style.width = 'max-content';
  list.style.maxWidth = 'none';
  const listWidth = Math.ceil(list.getBoundingClientRect().width);
  list.style.width = previousWidth;
  list.style.maxWidth = previousMaxWidth;

  if (!listWidth) return null;

  return {
    tabsClientWidth: container.clientWidth,
    tabsContentWidth: listWidth + horizontalPadding(container),
  };
};
