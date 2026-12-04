import { resolveInitialSidebarWidth } from '../provider';

describe('resolveInitialSidebarWidth', () => {
  it('defaults to the collapsed width when nothing is saved', () => {
    expect(resolveInitialSidebarWidth({})).toBe(56);
  });

  it('uses the width resolved by the server on the first render', () => {
    expect(resolveInitialSidebarWidth({ serverWidth: 56 })).toBe(56);
    expect(resolveInitialSidebarWidth({ serverWidth: 200 })).toBe(200);
  });

  it('keeps a width the user saved, even when the server sends none', () => {
    expect(resolveInitialSidebarWidth({ savedWidth: 200 })).toBe(200);
  });

  it('ignores invalid values and stays collapsed', () => {
    expect(
      resolveInitialSidebarWidth({ serverWidth: 'x', savedWidth: null })
    ).toBe(56);
  });
});
