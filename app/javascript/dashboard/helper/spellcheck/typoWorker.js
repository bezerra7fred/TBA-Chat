import knownUrl from './generated/known.txt.gz?url';
import suggestionsUrl from './generated/suggestions.txt.gz?url';
import { createTypoEngine } from './typoEngine';

let enginePromise = null;

const readGzipText = async url => {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not available');
  }

  const response = await fetch(url);
  if (!response.ok) throw new Error(`spellcheck asset ${response.status}`);

  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
};

const loadEngine = () => {
  if (!enginePromise) {
    enginePromise = Promise.all([
      readGzipText(knownUrl),
      readGzipText(suggestionsUrl),
    ])
      .then(([known, suggestions]) =>
        createTypoEngine({
          known: known.split('\n'),
          suggestions: suggestions.split('\n').filter(Boolean),
        })
      )
      .catch(error => {
        enginePromise = null;
        throw error;
      });
  }
  return enginePromise;
};

globalThis.onmessage = async event => {
  const { type, id, word } = event.data || {};

  if (type === 'warmup') {
    loadEngine().catch(() => {});
    return;
  }

  if (type !== 'correct') return;

  try {
    const engine = await loadEngine();
    globalThis.postMessage({ id, correction: engine.correct(word) });
  } catch {
    globalThis.postMessage({ id, correction: null });
  }
};
