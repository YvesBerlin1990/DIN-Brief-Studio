import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile, copyFile, mkdir, utimes } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const { createStorage, localDate } = createRequire(import.meta.url)('../src/main/storage.cjs');

const key = name => `din-brief-studio.${name}`;
const fresh = prefix => mkdtemp(join(tmpdir(), prefix));

test('legacy single-row workspace migrates to one row per key with a pre-migration backup', async () => {
  const directory = await fresh('din-migrate-');
  const data = { [key('library.v1.account.local')]: JSON.stringify([{ title: 'Alt' }]), [key('settings')]: '{"a":1}' };
  const legacy = new DatabaseSync(join(directory, 'arbeitsbereich.sqlite'));
  legacy.exec("CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE assets (scope TEXT NOT NULL, id TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(scope,id)); PRAGMA user_version=2;");
  legacy.prepare('INSERT INTO workspace VALUES(1,?,?)').run(JSON.stringify(data), new Date().toISOString());
  legacy.close();
  const store = createStorage(directory);
  assert.deepEqual(store.read(), data);
  assert.equal(store.recoveredFrom, null);
  store.close();
  const db = new DatabaseSync(join(directory, 'arbeitsbereich.sqlite'), { readOnly: true });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='workspace'").get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM entries').get().n, 2);
  db.close();
  const backups = await readdir(join(directory, 'Sicherungen'));
  assert.ok(backups.some(name => /^arbeitsbereich-v2-v3-\d+\.sqlite$/.test(name)));
  assert.ok(backups.includes(`arbeitsbereich-${localDate()}.sqlite`));
});

test('saves only write changed keys and delete removed keys', async () => {
  const directory = await fresh('din-perkey-');
  const store = createStorage(directory);
  store.save({ [key('a')]: 'eins', [key('b')]: 'zwei', [key('c')]: 'drei' });
  const other = new DatabaseSync(join(directory, 'arbeitsbereich.sqlite'));
  other.prepare('UPDATE entries SET value=? WHERE key=?').run('extern', key('a'));
  store.save({ [key('a')]: 'eins', [key('b')]: 'neu' });
  const rows = Object.fromEntries(other.prepare('SELECT key, value FROM entries').all().map(row => [row.key, row.value]));
  other.close();
  assert.deepEqual(rows, { [key('a')]: 'extern', [key('b')]: 'neu' }, 'unveränderter Schlüssel wurde nicht neu geschrieben');
  assert.deepEqual(store.read(), { [key('a')]: 'eins', [key('b')]: 'neu' });
  assert.throws(() => store.save({ [key('b')]: 'neu', outside: 'x' }), /Ungültiger/);
  assert.deepEqual(store.read(), { [key('a')]: 'eins', [key('b')]: 'neu' });
  store.close();
});

test('large libraries above the former global cap are still saved', async () => {
  const directory = await fresh('din-large-');
  let store = createStorage(directory);
  const chunk = 'x'.repeat(12 * 1024 * 1024);
  const data = { [key('a')]: chunk, [key('b')]: chunk, [key('c')]: chunk };
  store.save(data); store.close(); store = createStorage(directory);
  assert.equal(Object.values(store.read()).join('').length, 36 * 1024 * 1024);
  store.close();
});

test('a corrupt database is moved aside and restored from the newest backup', async () => {
  const directory = await fresh('din-corrupt-');
  let store = createStorage(directory);
  const data = { [key('library')]: 'gesichert' };
  store.save(data); store.close();
  store = createStorage(directory); store.close();
  const backups = join(directory, 'Sicherungen');
  const [daily] = await readdir(backups);
  await copyFile(join(backups, daily), join(backups, 'arbeitsbereich-v1-v2-1.sqlite'));
  await writeFile(join(backups, 'arbeitsbereich-v1-v2-1.sqlite'), 'kaputt');
  await utimes(join(backups, 'arbeitsbereich-v1-v2-1.sqlite'), new Date(0), new Date(0));
  await writeFile(join(directory, 'arbeitsbereich.sqlite'), 'kein SQLite '.repeat(500));
  store = createStorage(directory);
  assert.equal(store.recoveredFrom.backup, daily);
  assert.match(store.recoveredFrom.brokenFile, /^arbeitsbereich-defekt-/);
  assert.ok(existsSync(join(directory, store.recoveredFrom.brokenFile)));
  assert.deepEqual(store.read(), data);
  store.save({ [key('library')]: 'weiter' });
  store.close();
});

test('an unreadable legacy payload without backups starts empty instead of crashing', async () => {
  const directory = await fresh('din-badjson-');
  const legacy = new DatabaseSync(join(directory, 'arbeitsbereich.sqlite'));
  legacy.exec("CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL); PRAGMA user_version=2;");
  legacy.prepare('INSERT INTO workspace VALUES(1,?,?)').run('{abgeschnitten', 'x');
  legacy.close();
  const store = createStorage(directory);
  assert.deepEqual(store.recoveredFrom.backup, null);
  assert.deepEqual(store.read(), {});
  assert.ok((await readdir(directory)).some(name => name.startsWith('arbeitsbereich-defekt-')));
  store.close();
});

test('a failing daily backup does not prevent starting', async () => {
  const directory = await fresh('din-nobackup-');
  let store = createStorage(directory);
  store.save({ [key('a')]: 'b' }); store.close();
  await writeFile(join(directory, 'Sicherungen'), 'keine Ordner');
  const warn = console.warn; console.warn = () => {};
  try { store = createStorage(directory); } finally { console.warn = warn; }
  assert.deepEqual(store.read(), { [key('a')]: 'b' });
  store.close();
});

test('old migration backups are pruned to the newest two', async () => {
  const directory = await fresh('din-prune-');
  const backups = join(directory, 'Sicherungen');
  await mkdir(backups, { recursive: true });
  for (const stamp of [1, 2, 3, 4]) await writeFile(join(backups, `arbeitsbereich-v1-v2-${stamp}.sqlite`), '');
  for (const day of ['01', '02', '03', '04', '05', '06', '07', '08', '09']) await writeFile(join(backups, `arbeitsbereich-2020-01-${day}.sqlite`), '');
  const store = createStorage(directory); store.close();
  const names = (await readdir(backups)).sort();
  assert.deepEqual(names.filter(name => name.includes('-v1-v2-')), ['arbeitsbereich-v1-v2-3.sqlite', 'arbeitsbereich-v1-v2-4.sqlite']);
  assert.equal(names.filter(name => /\d{4}-\d{2}-\d{2}/.test(name)).length, 7);
});

test('a database from a newer program version is refused, not recovered', async () => {
  const directory = await fresh('din-newer-');
  const db = new DatabaseSync(join(directory, 'arbeitsbereich.sqlite'));
  db.exec('PRAGMA user_version=9'); db.close();
  assert.throws(() => createStorage(directory), /neuere Programmversion/);
  assert.ok(!(await readdir(directory)).some(name => name.includes('defekt')));
});
