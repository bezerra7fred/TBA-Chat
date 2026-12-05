// Main-thread handle for the typo worker. The dictionary never leaves the
// origin: the worker fetches the two gzip assets bundled with the app.

let worker = null;
let unavailable = false;
let sequence = 0;
const pending = new Map();

const getWorker = () => {
  if (worker || unavailable) return worker;
  if (typeof Worker === 'undefined') {
    unavailable = true;
    return null;
  }

  try {
    worker = new Worker(new URL('./typoWorker.js', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = event => {
      const { id, correction } = event.data || {};
      const resolve = pending.get(id);
      if (!resolve) return;
      pending.delete(id);
      resolve(correction || null);
    };
    worker.onerror = () => {
      unavailable = true;
      pending.forEach(resolve => resolve(null));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    unavailable = true;
    worker = null;
  }

  return worker;
};

export const warmupTypoChecker = () => {
  getWorker()?.postMessage({ type: 'warmup' });
};

export const requestTypoCorrection = (word, timeoutMs = 2000) => {
  const activeWorker = getWorker();
  if (!activeWorker) return Promise.resolve(null);

  sequence += 1;
  const id = sequence;
  return new Promise(resolve => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      resolve(null);
    }, timeoutMs);

    pending.set(id, correction => {
      clearTimeout(timeout);
      resolve(correction);
    });
    activeWorker.postMessage({ type: 'correct', id, word });
  });
};

export const resetTypoChecker = () => {
  worker?.terminate();
  worker = null;
  unavailable = false;
  pending.clear();
  sequence = 0;
};
