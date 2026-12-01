import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { installLocalOnlyPolicy } = createRequire(import.meta.url)('../src/main/local-only.cjs');

test('Die Briefsitzung blockiert entfernte Protokolle und fremde Studio-Ursprünge vor dem Netzverkehr', () => {
  let handler;
  installLocalOnlyPolicy({ webRequest: { onBeforeRequest: (filter, callback) => { assert.deepEqual(filter, { urls: ['<all_urls>'] }); handler = callback; } } });
  for (const url of ['https://example.invalid/', 'http://127.0.0.1:4173/', 'wss://example.invalid/', 'ws://localhost/', 'ftp://example.invalid/', 'studio://foreign/', 'studio://user@app/', 'studio://app:443/', 'ungültig']) {
    handler({ url }, result => assert.equal(result.cancel, true, url));
  }
  for (const url of ['studio://app/index.html', 'file:///C:/fiktiv/index.html', 'blob:studio://app/id', 'data:image/png;base64,AA==', 'devtools://devtools/']) {
    handler({ url }, result => assert.equal(result.cancel, false, url));
  }
});
