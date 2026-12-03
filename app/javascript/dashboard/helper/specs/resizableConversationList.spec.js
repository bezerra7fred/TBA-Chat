import {
  LIST_MIN_WIDTH,
  clampListWidth,
  defaultListWidth,
  listWidthBounds,
  resolveListWidth,
} from '../resizableConversationList';

describe('resizableConversationList', () => {
  it('keeps the previous fixed widths as the default', () => {
    expect(defaultListWidth(1280)).toBe(340);
    expect(defaultListWidth(1920)).toBe(412);
  });

  it('never lets the list hide the chat', () => {
    expect(listWidthBounds(1280)).toEqual({ min: 260, max: 640 });
    expect(listWidthBounds(900)).toEqual({ min: 260, max: 480 });
  });

  it('clamps a drag to the bounds', () => {
    expect(clampListWidth(100, 1280)).toBe(LIST_MIN_WIDTH);
    expect(clampListWidth(2000, 1280)).toBe(640);
    expect(clampListWidth(420, 1280)).toBe(420);
  });

  it('drops a stored width that no longer fits the screen', () => {
    expect(resolveListWidth('420', 1280)).toBe(420);
    expect(resolveListWidth('640', 900)).toBeNull();
    expect(resolveListWidth('100', 1280)).toBeNull();
    expect(resolveListWidth('', 1280)).toBeNull();
    expect(resolveListWidth('abc', 1280)).toBeNull();
  });
});
