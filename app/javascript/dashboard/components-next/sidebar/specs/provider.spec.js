import { resolveInitialSidebarWidth } from '../provider';

describe('resolveInitialSidebarWidth', () => {
  it('defaults to the collapsed width when nothing is saved', () => {
    expect(resolveInitialSidebarWidth({})).toBe(56);
  });

  it('uses the width resolved by the server on the first render', () => {
    expect(resolveInitialSidebarWidth({ serverWidth: 56 })).toBe(56);
    expect(resolveInitialSidebarWidth({ serverWidth: 200 })).toBe(200);
  });

  it('keeps a migrated width the user saved over the shell value', () => {
    expect(
      resolveInitialSidebarWidth({
        serverWidth: 56,
        savedWidth: 342,
        preferenceMigrated: true,
      })
    ).toBe(342);
  });

  it('uses the width cached in this browser over the shell value', () => {
    expect(
      resolveInitialSidebarWidth({ serverWidth: 56, cachedWidth: 342 })
    ).toBe(342);
  });

  it('ignores a legacy 200 saved before the migration', () => {
    expect(
      resolveInitialSidebarWidth({
        serverWidth: 200,
        savedWidth: 200,
        preferenceMigrated: false,
      })
    ).toBe(56);
  });

  it('ignores invalid values and stays collapsed', () => {
    expect(
      resolveInitialSidebarWidth({ serverWidth: 'x', savedWidth: null })
    ).toBe(56);
  });
});
