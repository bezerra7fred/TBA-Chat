import { getNextPage } from '../conversationPagination';

describe('conversation pagination', () => {
  it('starts at page 1 when the tab has no stored page', () => {
    expect(getNextPage(undefined)).toBe(1);
    expect(getNextPage(null)).toBe(1);
  });

  it('does not turn a poisoned page into NaN', () => {
    expect(getNextPage(NaN)).toBe(1);
    expect(getNextPage('not-a-number')).toBe(1);
  });

  it('advances from the stored page', () => {
    expect(getNextPage(0)).toBe(1);
    expect(getNextPage(1)).toBe(2);
    expect(getNextPage('2')).toBe(3);
  });
});
