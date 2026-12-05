import { buildConversationList } from '../../conversations/helpers/actionHelpers';

const buildContext = () => ({
  dispatch: vi.fn(),
  commit: vi.fn(),
});

describe('buildConversationList pagination', () => {
  it('marks the end when the page has fewer rows than the page size', () => {
    const context = buildContext();

    buildConversationList(
      context,
      { page: 1 },
      { payload: [{ id: 1, meta: { sender: { id: 10 } } }], meta: {} },
      'groups'
    );

    expect(context.dispatch).toHaveBeenCalledWith(
      'conversationPage/setEndReached',
      { filter: 'groups' },
      { root: true }
    );
  });

  it('does not store a NaN page from an aborted or first request', () => {
    const context = buildContext();

    buildConversationList(
      context,
      { page: NaN },
      { payload: [{ id: 1, meta: { sender: { id: 10 } } }], meta: {} },
      'groups'
    );

    expect(context.dispatch).not.toHaveBeenCalledWith(
      'conversationPage/setCurrentPage',
      expect.anything(),
      expect.anything()
    );
  });

  it('keeps pagination open for a full page', () => {
    const context = buildContext();
    const payload = Array.from({ length: 25 }, (_, index) => ({
      id: index + 1,
      meta: { sender: { id: index + 1 } },
    }));

    buildConversationList(
      context,
      { page: 1 },
      { payload, meta: {} },
      'groups'
    );

    expect(context.dispatch).not.toHaveBeenCalledWith(
      'conversationPage/setEndReached',
      expect.anything(),
      expect.anything()
    );
  });
});
