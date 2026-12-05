// Geometry of the conversation list / chat splitter. Kept apart from the view
// so the limits and the stored-value rules can be tested on their own.
export const LIST_MIN_WIDTH = 260;
export const CHAT_MIN_WIDTH = 420;
export const LIST_MAX_DEFAULT = 640;

export const listWidthBounds = viewportWidth => {
  const max = Math.max(
    LIST_MIN_WIDTH,
    Math.min(LIST_MAX_DEFAULT, viewportWidth - CHAT_MIN_WIDTH)
  );
  return { min: LIST_MIN_WIDTH, max };
};

// The default (and the double-click reset) is the widest list the screen can
// hold: enough for all assignment tabs without cutting a label, while the chat
// still keeps CHAT_MIN_WIDTH.
export const defaultListWidth = viewportWidth =>
  listWidthBounds(viewportWidth).max;

export const clampListWidth = (width, viewportWidth) => {
  const { min, max } = listWidthBounds(viewportWidth);
  return Math.min(Math.max(width, min), max);
};

export const resolveListWidth = (storedWidth, viewportWidth) => {
  const width = Number(storedWidth);
  if (!Number.isFinite(width) || width <= 0) return null;

  const { min, max } = listWidthBounds(viewportWidth);
  // A value saved on a wider screen is discarded instead of shrinking the chat.
  return width < min || width > max ? null : width;
};

// Drags are followed on the window: the pointer leaves the 8px handle as soon
// as the drag starts, and an overlay would swallow the move events otherwise.
export const startListDrag = ({
  startX,
  startWidth,
  viewportWidth,
  onResize,
  onEnd,
  target = window,
}) => {
  const move = event =>
    onResize(
      clampListWidth(startWidth + (event.clientX - startX), viewportWidth)
    );

  const stop = () => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', stop);
    target.removeEventListener('pointercancel', stop);
    onEnd?.();
  };

  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);

  return stop;
};
