/// <reference types="vitest/jsdom" />

// Node 26 exposes process-level Web Storage globals even without a storage file.
// Vitest preserves those existing globals rather than replacing them with jsdom's
// stores. Bind browser tests to jsdom so persistence stays in-memory and spies
// on the browser Storage prototype exercise the same objects as application code.
for (const key of ['localStorage', 'sessionStorage'] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value: jsdom.window[key],
  });
}
