import { EditorState, TextSelection } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';
import { messageSchema } from '@chatwoot/prosemirror-schema';
import {
  createAutocorrectPlugin,
  getWordToCorrect,
  isCorrectableWord,
  suggestCorrection,
} from './autocorrect';
import { getPtBrCorrector } from './ptBr';

const SPELLED = {
  voce: 'você',
  nao: 'não',
  esta: 'está',
};

const fakeSpell = {
  correct: word => !SPELLED[word],
  suggest: word => (SPELLED[word] ? [SPELLED[word]] : []),
};

const docFromText = text =>
  messageSchema.node('doc', null, [
    messageSchema.node(
      'paragraph',
      null,
      text ? [messageSchema.text(text)] : []
    ),
  ]);

const setup = ({ text = '', enabled = true, correct } = {}) => {
  const plugin = createAutocorrectPlugin({
    isEnabled: () => enabled,
    getSpellchecker: () => fakeSpell,
    onCorrect: correct,
  });
  let state = EditorState.create({
    doc: docFromText(text),
    plugins: [history(), plugin],
  });
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  const view = {
    get state() {
      return state;
    },
    dispatch: transaction => {
      state = state.apply(transaction);
    },
  };
  return {
    view,
    plugin,
    text: () => state.doc.textContent,
    caret: () => state.selection.from,
    undoLast: () => undo(state, transaction => view.dispatch(transaction)),
  };
};

describe('autocorrect helpers', () => {
  it('accepts a plain lowercase word', () => {
    expect(isCorrectableWord('voce', '')).toBe(true);
  });

  it('skips names, acronyms, numbers and triggers', () => {
    expect(isCorrectableWord('Voce', '')).toBe(false);
    expect(isCorrectableWord('TBA', '')).toBe(false);
    expect(isCorrectableWord('voce2', '')).toBe(false);
    expect(isCorrectableWord('joao', '@')).toBe(false);
    expect(isCorrectableWord('com', 'https://exemplo.')).toBe(false);
    expect(isCorrectableWord('com', 'www.exemplo.')).toBe(false);
  });

  it('takes the first suggestion that keeps the typed letter', () => {
    expect(suggestCorrection(fakeSpell, 'voce')).toBe('você');
    const wild = {
      correct: () => false,
      suggest: () => ['outra', 'você'],
    };
    expect(suggestCorrection(wild, 'voce')).toBe('você');
  });

  it('finds the word that ends at the caret', () => {
    const { view } = setup({ text: 'bom dia voce' });
    expect(getWordToCorrect(view.state, view.state.selection.from)).toEqual({
      from: view.state.selection.from - 4,
      to: view.state.selection.from,
      text: 'voce',
    });
  });
});

describe('autocorrect plugin', () => {
  it('fixes the word when it is closed with a space', () => {
    const correct = vi.fn();
    const { view, plugin, text, caret } = setup({ text: 'voce', correct });

    expect(
      plugin.props.handleTextInput(
        view,
        view.state.selection.from,
        view.state.selection.from,
        ' '
      )
    ).toBe(true);

    expect(text()).toBe('você ');
    expect(caret()).toBe(6);
    expect(correct).toHaveBeenCalledWith({
      original: 'voce',
      corrected: 'você',
    });
  });

  it('fixes the word on Enter without eating the key', () => {
    const { view, plugin, text } = setup({ text: 'nao' });

    expect(plugin.props.handleKeyDown(view, { key: 'Enter' })).toBe(false);
    expect(text()).toBe('não');
  });

  it('restores the typed word with undo', () => {
    const { view, plugin, text, undoLast } = setup({ text: 'voce' });
    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    expect(text()).toBe('você ');

    undoLast();
    expect(text()).toBe('voce');
  });

  it('stops correcting a word the user restored by hand', () => {
    const { view, plugin, text, undoLast } = setup({ text: 'voce' });
    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    undoLast();

    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    expect(text()).toBe('voce');
  });

  it('leaves a fenced code block untouched', () => {
    const plugin = createAutocorrectPlugin({
      isEnabled: () => true,
      getSpellchecker: () => fakeSpell,
    });
    let state = EditorState.create({
      doc: messageSchema.node('doc', null, [
        messageSchema.node('code_block', null, [messageSchema.text('voce')]),
      ]),
    });
    state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
    const view = {
      get state() {
        return state;
      },
      dispatch: transaction => {
        state = state.apply(transaction);
      },
    };

    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );

    expect(state.doc.textContent).toBe('voce');
  });

  it('leaves mentions and URLs untouched', () => {
    const mention = setup({ text: '@joao' });
    mention.plugin.props.handleTextInput(
      mention.view,
      mention.view.state.selection.from,
      mention.view.state.selection.from,
      ' '
    );
    expect(mention.text()).toBe('@joao');

    const url = setup({ text: 'https://exemplo.com' });
    url.plugin.props.handleTextInput(
      url.view,
      url.view.state.selection.from,
      url.view.state.selection.from,
      ' '
    );
    expect(url.text()).toBe('https://exemplo.com');
  });

  it('corrects real pt-BR words through the compact corrector', () => {
    const plugin = createAutocorrectPlugin({
      isEnabled: () => true,
      getSpellchecker: () => getPtBrCorrector(),
    });
    let state = EditorState.create({
      doc: docFromText('voce'),
      plugins: [history(), plugin],
    });
    state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
    const view = {
      get state() {
        return state;
      },
      dispatch: transaction => {
        state = state.apply(transaction);
      },
    };

    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );

    expect(state.doc.textContent).toBe('você ');
  });

  it('keeps the typed word after the first undo', () => {
    const plugin = createAutocorrectPlugin({
      isEnabled: () => true,
      getSpellchecker: () => fakeSpell,
    });
    let state = EditorState.create({
      doc: docFromText(''),
      plugins: [history(), plugin],
    });
    const view = {
      get state() {
        return state;
      },
      dispatch: transaction => {
        state = state.apply(transaction);
      },
    };

    'voce'.split('').forEach(character => {
      view.dispatch(view.state.tr.insertText(character));
    });
    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    expect(state.doc.textContent).toBe('você ');

    // First undo removes only the correction, restoring the typed word.
    undo(state, transaction => view.dispatch(transaction));
    expect(state.doc.textContent).toBe('voce');

    // Second undo removes the typing that came before it.
    undo(state, transaction => view.dispatch(transaction));
    expect(state.doc.textContent).toBe('');
  });

  it('applies an asynchronous dictionary correction after the word closes', async () => {
    const plugin = createAutocorrectPlugin({
      isEnabled: () => true,
      getSpellchecker: () => ({
        correct: word => word === 'mensagem',
        suggest: () => [],
      }),
      getAsyncCorrector: () => word =>
        Promise.resolve(word === 'mensage' ? 'mensagem' : null),
    });
    let state = EditorState.create({
      doc: docFromText('mensage'),
      plugins: [history(), plugin],
    });
    state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
    const view = {
      get state() {
        return state;
      },
      docView: {},
      dispatch: transaction => {
        state = state.apply(transaction);
      },
    };

    const handled = plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    expect(handled).toBe(false);

    // The editor inserts the boundary after the handler returns false.
    view.dispatch(view.state.tr.insertText(' '));
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });

    expect(state.doc.textContent).toBe('mensagem ');
  });

  it('ignores the asynchronous answer when the user kept typing', async () => {
    const plugin = createAutocorrectPlugin({
      isEnabled: () => true,
      getSpellchecker: () => ({
        correct: () => false,
        suggest: () => [],
      }),
      getAsyncCorrector: () => () => Promise.resolve('mensagem'),
    });
    let state = EditorState.create({
      doc: docFromText('mensage'),
      plugins: [history(), plugin],
    });
    state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
    const view = {
      get state() {
        return state;
      },
      docView: {},
      dispatch: transaction => {
        state = state.apply(transaction);
      },
    };

    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    view.dispatch(view.state.tr.insertText(' a'));
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });

    expect(state.doc.textContent).toBe('mensage a');
  });

  it.each([
    ['vocee', 'voce', 'você'],
    ['naoo', 'nao', 'não'],
    ['mensgaem', 'mensagem', 'mensagem'],
  ])(
    'chains %s into %s and undoes to the typed word',
    async (typed, dictionaryForm, expected) => {
      const spell = {
        correct: word => !['voce', 'nao'].includes(word),
        suggest: word => ({ voce: ['você'], nao: ['não'] })[word] || [],
      };
      const plugin = createAutocorrectPlugin({
        isEnabled: () => true,
        getSpellchecker: () => spell,
        getAsyncCorrector: () => word =>
          Promise.resolve(word === typed ? dictionaryForm : null),
      });
      let state = EditorState.create({
        doc: docFromText(typed),
        plugins: [history(), plugin],
      });
      state = state.apply(
        state.tr.setSelection(TextSelection.atEnd(state.doc))
      );
      const view = {
        get state() {
          return state;
        },
        docView: {},
        dispatch: transaction => {
          state = state.apply(transaction);
        },
      };

      plugin.props.handleTextInput(
        view,
        view.state.selection.from,
        view.state.selection.from,
        ' '
      );
      view.dispatch(view.state.tr.insertText(' '));
      await new Promise(resolve => {
        setTimeout(resolve, 0);
      });

      expect(state.doc.textContent).toBe(`${expected} `);

      undo(state, transaction => view.dispatch(transaction));
      // The typed space predates the correction, so undo restores it too.
      expect(state.doc.textContent).toBe(`${typed} `);
    }
  );

  it('never sends protected words to the dictionary worker', () => {
    const asyncCorrector = vi.fn(() => Promise.resolve('corrigido'));
    const plugin = createAutocorrectPlugin({
      isEnabled: () => true,
      getSpellchecker: () => ({ correct: () => true, suggest: () => [] }),
      getAsyncCorrector: () => asyncCorrector,
    });

    ['Joao', 'TBA', 'NAO', 'vocee2', '@vocee', 'https://exemplo.com'].forEach(
      word => {
        let state = EditorState.create({
          doc: docFromText(word),
          plugins: [history(), plugin],
        });
        state = state.apply(
          state.tr.setSelection(TextSelection.atEnd(state.doc))
        );
        const view = {
          get state() {
            return state;
          },
          docView: {},
          dispatch: transaction => {
            state = state.apply(transaction);
          },
        };
        plugin.props.handleTextInput(
          view,
          view.state.selection.from,
          view.state.selection.from,
          ' '
        );
      }
    );

    expect(asyncCorrector).not.toHaveBeenCalled();
  });

  it('does nothing when the preference is off', () => {
    const { view, plugin, text } = setup({ text: 'voce', enabled: false });
    plugin.props.handleTextInput(
      view,
      view.state.selection.from,
      view.state.selection.from,
      ' '
    );
    expect(text()).toBe('voce');
  });
});
