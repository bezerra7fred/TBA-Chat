import {
  movedDuringPress,
  shouldOpenReplyOnDoubleClick,
} from '../messageInteractions';

describe('messageInteractions', () => {
  it('opens the reply on a plain double click', () => {
    expect(shouldOpenReplyOnDoubleClick({ replyEnabled: true })).toBe(true);
  });

  it('never opens the reply on an interactive target', () => {
    expect(
      shouldOpenReplyOnDoubleClick({
        replyEnabled: true,
        isInteractive: true,
      })
    ).toBe(false);
  });

  it('never opens the reply while the user is selecting text', () => {
    expect(
      shouldOpenReplyOnDoubleClick({
        replyEnabled: true,
        selectedByDrag: true,
      })
    ).toBe(false);
  });

  it('does nothing when the message cannot be replied to', () => {
    expect(shouldOpenReplyOnDoubleClick({ replyEnabled: false })).toBe(false);
  });

  it('flags a press as a selection drag past the tolerance', () => {
    expect(movedDuringPress({ x: 10, y: 10 }, { x: 18, y: 10 })).toBe(false);
    expect(movedDuringPress({ x: 10, y: 10 }, { x: 19, y: 10 })).toBe(true);
    expect(movedDuringPress(null, { x: 30, y: 30 })).toBe(false);
  });
});
