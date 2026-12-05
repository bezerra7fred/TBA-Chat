// The page a tab should request next. The first visit of a tab (no stored
// page, or a poisoned NaN from an aborted request) starts at page 1 instead of
// turning into `page=NaN` and looping on an empty list.
export const getNextPage = currentPage => {
  const page = Number(currentPage);
  return Number.isFinite(page) && page >= 0 ? page + 1 : 1;
};
