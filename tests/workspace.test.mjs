import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createWorkspaceStorage } from '../src/renderer/scripts/library/workspace-storage.js';
import { createDocument, readLibrary, parseWorkspaceArchive } from '../src/renderer/scripts/library/document-library.js';
const { createStorage } = createRequire(import.meta.url)('../src/main/storage.cjs');

test('SQLite commits survive restart and create a consistent daily backup', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'din-brief-db-'));
  let store = createStorage(directory);
  const data = { 'din-brief-studio.library.v1.account.local': JSON.stringify([{ title: 'Mein Brief' }]) };
  store.save(data); store.close(); store = createStorage(directory);
  assert.deepEqual(store.read(), data);
  assert.throws(() => store.save({ arbitrary: 'outside the app namespace' }));
  assert.deepEqual(store.read(), data);
  assert.equal((await readdir(join(directory, 'Sicherungen'))).length, 1);
  store.close();
});

test('native storage retains edits made while another commit is running', async () => {
  const commits = [];
  let release;
  const native = { loadStorage: async () => ({}), saveStorage: async value => { commits.push(value); if (commits.length === 1) await new Promise(resolve => { release = resolve; }); } };
  const store = await createWorkspaceStorage(native, null);
  store.setItem('din-brief-studio.test', 'first');
  const pending = store.flush();
  store.setItem('din-brief-studio.test', 'second');
  release(); await pending; await store.flush();
  assert.equal(commits.at(-1)['din-brief-studio.test'], 'second');
});

test('failed native commits are reported and remain retryable', async () => {
  let fails = true;
  const statuses = [];
  const store = await createWorkspaceStorage({ loadStorage: async () => ({}), saveStorage: async () => { if (fails) throw new Error('Disk full'); } }, null);
  store.subscribe(status => statuses.push(status));
  store.setItem('din-brief-studio.test', 'keep me');
  await assert.rejects(store.flush(), /Disk full/);
  assert.equal(statuses.includes('saved'), false);
  assert.equal(statuses.includes('error'), true);
  fails = false; await store.flush();
  assert.equal(statuses.at(-1), 'saved');
  assert.equal(store.getItem('din-brief-studio.test'), 'keep me');
});

test('library documents own their snapshots and backup import rejects broken collections', () => {
  const source = { subject: 'Erster Brief', recipient: 'Name\nStraße\nOrt' };
  const original = createDocument(source), copy = createDocument(original.letter, 'Kopie');
  source.subject = 'Changed'; copy.letter.subject = 'Independent';
  assert.equal(original.letter.subject, 'Erster Brief');
  assert.notEqual(original.id, copy.id);
  const backup = { kind: 'din-brief-workspace', schemaVersion: 1, documents: [original, copy], senderProfiles: [], recipients: [{ id: '1', name: 'Firma', address: 'Straße 1' }], snippets: [] };
  assert.equal(parseWorkspaceArchive(JSON.stringify(backup)).documents.length, 2);
  backup.recipients[0].address = { unexpected: 'object' };
  assert.throws(() => parseWorkspaceArchive(JSON.stringify(backup)), /ungültige/);
  assert.deepEqual(readLibrary('broken JSON'), []);
});
