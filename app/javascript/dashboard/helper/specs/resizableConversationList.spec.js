import {
  LIST_MIN_WIDTH,
  clampListWidth,
  defaultListWidth,
  listWidthBounds,
  resolveListWidth,
  startListDrag,
} from '../resizableConversationList';

describe('resizableConversationList', () => {
  it('defaults to the widest list the screen can hold', () => {
    expect(defaultListWidth(1280)).toBe(640);
    expect(defaultListWidth(1920)).toBe(640);
    expect(defaultListWidth(968)).toBe(548);
    expect(defaultListWidth(700)).toBe(280);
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

  it('follows the pointer on the window and stops on release', () => {
    const listeners = {};
    const target = {
      addEventListener: (type, handler) => {
        listeners[type] = handler;
      },
      removeEventListener: (type, handler) => {
        if (listeners[type] === handler) delete listeners[type];
      },
    };
    const widths = [];
    let ended = 0;

    const stop = startListDrag({
      startX: 400,
      startWidth: 340,
      viewportWidth: 1280,
      onResize: width => widths.push(width),
      onEnd: () => {
        ended += 1;
      },
      target,
    });

    expect(Object.keys(listeners).sort()).toEqual([
      'pointercancel',
      'pointermove',
      'pointerup',
    ]);

    listeners.pointermove({ clientX: 460 });
    listeners.pointermove({ clientX: 9999 });
    expect(widths).toEqual([400, 640]);

    listeners.pointerup();
    expect(ended).toBe(1);
    expect(listeners.pointerup).toBeUndefined();

    stop();
    expect(ended).toBe(2);
  });
});
