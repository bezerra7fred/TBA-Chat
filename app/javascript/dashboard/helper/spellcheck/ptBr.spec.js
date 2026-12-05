import { getPtBrCorrector } from './ptBr';

describe('pt-BR corrector', () => {
  const corrector = getPtBrCorrector();

  it('offers the accented form for a common accentless word', () => {
    expect(corrector.correct('voce')).toBe(false);
    expect(corrector.suggest('voce')).toEqual(['você']);
    expect(corrector.suggest('nao')).toEqual(['não']);
  });

  it('accepts the corrected word', () => {
    expect(corrector.correct('você')).toBe(true);
    expect(corrector.suggest('você')).toEqual([]);
  });

  it('never invents a suggestion for a word outside the list', () => {
    expect(corrector.suggest('casa')).toEqual([]);
    expect(corrector.suggest('mensagem')).toEqual([]);
  });

  it('returns the same static lookup, with no load to wait for', () => {
    expect(getPtBrCorrector()).toBe(getPtBrCorrector());
    expect(typeof corrector.suggest).toBe('function');
  });
});
