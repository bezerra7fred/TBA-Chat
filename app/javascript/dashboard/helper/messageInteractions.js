// A double click opens the reply only when it did not select text and did not
// land on an element with its own action (link, mention, chip, media, button).
export const DOUBLE_CLICK_MOVE_TOLERANCE_PX = 8;

export const shouldOpenReplyOnDoubleClick = ({
  selectedByDrag = false,
  replyEnabled = false,
  isInteractive = false,
} = {}) => !selectedByDrag && Boolean(replyEnabled) && !isInteractive;

export const movedDuringPress = (
  origin,
  position,
  tolerance = DOUBLE_CLICK_MOVE_TOLERANCE_PX
) => {
  if (!origin || !position) return false;
  return (
    Math.abs(position.x - origin.x) > tolerance ||
    Math.abs(position.y - origin.y) > tolerance
  );
};
