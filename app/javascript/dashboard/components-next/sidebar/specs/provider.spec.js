import { resolveInitialSidebarWidth } from '../provider';

describe('resolveInitialSidebarWidth', () => {
  it('defaults to the collapsed width when nothing is saved', () => {
    expect(resolveInitialSidebarWidth({})).toBe(56);
  });

  it('uses the width resolved by the server on the first render', () => {
    expect(resolveInitialSidebarWidth({ serverWidth: 56 })).toBe(56);
    expect(resolveInitialSidebarWidth({ serverWidth: 200 })).toBe(200);
  });

  it('keeps a width the user saved, even when the server sends another one', () => {
    expect(
      resolveInitialSidebarWidth({ serverWidth: 56, savedWidth: 342 })
    ).toBe(342);
  });

  it('keeps the width cached in this browser over a stale profile value', () => {
    expect(
      resolveInitialSidebarWidth({
        serverWidth: 56,
        savedWidth: 200,
        cachedWidth: 342,
      })
    ).toBe(342);
  });

  it('ignores invalid values and stays collapsed', () => {
    expect(
      resolveInitialSidebarWidth({ serverWidth: 'x', savedWidth: null })
    ).toBe(56);
  });
});
