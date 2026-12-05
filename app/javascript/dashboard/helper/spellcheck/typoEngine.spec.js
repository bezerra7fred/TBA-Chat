import { createTypoEngine } from './typoEngine';

const build = (known, suggestions) => createTypoEngine({ known, suggestions });

describe('typo engine', () => {
  const engine = build(
    ['casa', 'mesa', 'porta', 'mensagem', 'esta'],
    ['casa', 'mesa', 'porta', 'mensagem', 'caneta', 'janela', 'voce', 'nao']
  );

  it('leaves a known word untouched', () => {
    expect(engine.correct('casa')).toBeNull();
    expect(engine.correct('esta')).toBeNull();
    expect(engine.correct('mensagem')).toBeNull();
  });

  it('corrects a missing, extra or swapped letter when only one word fits', () => {
    expect(engine.correct('csa')).toBe('casa');
    expect(engine.correct('csaa')).toBe('casa');
    expect(engine.correct('mensage')).toBe('mensagem');
    expect(engine.correct('mensgaem')).toBe('mensagem');
    expect(engine.correct('vocee')).toBe('voce');
    expect(engine.correct('naoo')).toBe('nao');
  });

  it('leaves a single wrong letter as typed', () => {
    expect(engine.correct('caza')).toBeNull();
  });

  it('does not choose when more than one correction is plausible', () => {
    const ambiguous = build([], ['casa', 'caso']);
    expect(ambiguous.correct('cas')).toBeNull();
  });

  it('does not correct a word with no close frequent candidate', () => {
    expect(engine.correct('xyzabc')).toBeNull();
    expect(engine.correct('cs')).toBeNull();
  });
});
