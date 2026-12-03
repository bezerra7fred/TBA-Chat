import { isDuplicateMentionTrigger } from '../mentionTrigger';

const viewWithTextBefore = text => ({
  state: {
    selection: { from: text.length },
    doc: {
      textBetween: (from, to) => text.slice(from, to),
    },
  },
});

describe('mentionTrigger', () => {
  it('swallows a second @ right after another one', () => {
    expect(
      isDuplicateMentionTrigger({ key: '@' }, viewWithTextBefore('@@'))
    ).toBe(true);
    expect(
      isDuplicateMentionTrigger({ key: '@' }, viewWithTextBefore('@'))
    ).toBe(true);
  });

  it('keeps the first @ and any @ after normal text', () => {
    expect(
      isDuplicateMentionTrigger({ key: '@' }, viewWithTextBefore(''))
    ).toBe(false);
    expect(
      isDuplicateMentionTrigger({ key: '@' }, viewWithTextBefore('Oi '))
    ).toBe(false);
  });

  it('ignores other keys and modified shortcuts', () => {
    expect(
      isDuplicateMentionTrigger({ key: '4' }, viewWithTextBefore('@@'))
    ).toBe(false);
    expect(
      isDuplicateMentionTrigger(
        { key: '@', ctrlKey: true },
        viewWithTextBefore('@@')
      )
    ).toBe(false);
    expect(isDuplicateMentionTrigger({ key: '@' }, null)).toBe(false);
  });
});
