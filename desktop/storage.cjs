const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 3;
const DATABASE_NAME = 'arbeitsbereich.sqlite';
const ENTRY_LIMIT = 64 * 1024 * 1024;
const MAX_ENTRIES = 10000;
const DAILY_BACKUPS = 7;
const MIGRATION_BACKUPS = 2;
const DAILY_BACKUP = /^arbeitsbereich-\d{4}-\d{2}-\d{2}\.sqlite$/;
const MIGRATION_BACKUP = /^arbeitsbereich-v\d+-v\d+-(\d+)\.sqlite$/;

function validateAssetKey(scope,id) {
  if(typeof scope !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(scope) || typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))throw new Error('Ungültige Dateiablage.');
}

function validateEntry(key, item) {
  if (typeof key !== 'string' || !key.startsWith('din-brief-studio.') || key.length > 240 || typeof item !== 'string') throw new Error('Ungültiger Speichereintrag.');
  // Ein UTF-8-Zeichen belegt höchstens 3 Bytes je UTF-16-Einheit; nur Grenzfälle genau zählen.
  if (item.length * 3 > ENTRY_LIMIT && Buffer.byteLength(item) > ENTRY_LIMIT) throw new Error('Ein Speichereintrag ist zu groß (maximal 64 MB).');
}

function validateStorage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ungültiger Arbeitsbereich.');
  const entries = Object.entries(value);
  if (entries.length > MAX_ENTRIES) throw new Error('Der Arbeitsbereich enthält zu viele Einträge.');
  for (const [key, item] of entries) validateEntry(key, item);
  return value;
}

class CorruptStorageError extends Error {}
function isCorruption(error) {
  return error instanceof CorruptStorageError || [11, 26].includes(error?.errcode) || /not a database|malformed|corrupt/i.test(error?.message || '');
}

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function timestamp(date = new Date()) {
  return `${localDate(date)}_${String(date.getHours()).padStart(2, '0')}-${String(date.getMinutes()).padStart(2, '0')}-${String(date.getSeconds()).padStart(2, '0')}`;
}
function listBackups(backups) {
  try { return fs.readdirSync(backups).filter(name => DAILY_BACKUP.test(name) || MIGRATION_BACKUP.test(name)); }
  catch { return []; }
}
function backupInto(db, backups, name) {
  const filename = path.join(backups, name);
  try {
    fs.mkdirSync(backups, { recursive: true });
    db.prepare('VACUUM INTO ?').run(filename);
    return true;
  } catch (error) {
    console.warn('Sicherung des Arbeitsbereichs fehlgeschlagen:', error?.message);
    try { fs.rmSync(filename, { force: true }); } catch { /* Unvollständige Sicherung bleibt im Zweifel liegen. */ }
    return false;
  }
}
function pruneBackups(backups) {
  const names = listBackups(backups);
  const daily = names.filter(name => DAILY_BACKUP.test(name)).sort().slice(0, -DAILY_BACKUPS);
  const migration = names.filter(name => MIGRATION_BACKUP.test(name)).sort((a, b) => Number(MIGRATION_BACKUP.exec(a)[1]) - Number(MIGRATION_BACKUP.exec(b)[1])).slice(0, -MIGRATION_BACKUPS);
  for (const name of [...daily, ...migration]) {
    try { fs.unlinkSync(path.join(backups, name)); } catch { /* Aufräumen ist nicht kritisch. */ }
  }
}

function openDatabase(filename, backups) {
  const db = new DatabaseSync(filename);
  try {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version > SCHEMA_VERSION) throw new Error('Dieser Arbeitsbereich benötigt eine neuere Programmversion.');
    const check = Object.values(db.prepare('PRAGMA quick_check').get() || {})[0];
    if (check !== 'ok') throw new CorruptStorageError('Die Datenbank ist beschädigt.');
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
    if (version < SCHEMA_VERSION) migrate(db, version, backups);
    const cache = new Map();
    for (const { key, value } of db.prepare('SELECT key, value FROM entries').all()) cache.set(key, value);
    if (cache.size || db.prepare('SELECT 1 FROM assets LIMIT 1').get()) {
      const daily = `arbeitsbereich-${localDate()}.sqlite`;
      if (!fs.existsSync(path.join(backups, daily))) backupInto(db, backups, daily);
    }
    pruneBackups(backups);
    return { db, cache };
  } catch (error) {
    try { db.close(); } catch { /* bereits geschlossen */ }
    throw error;
  }
}

function migrate(db, version, backups) {
  const legacyTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace'").get();
  let legacy = {};
  if (legacyTable) {
    const payload = db.prepare('SELECT payload FROM workspace WHERE id=1').get()?.payload;
    if (payload !== undefined) {
      try { legacy = JSON.parse(payload); } catch { throw new CorruptStorageError('Der gespeicherte Arbeitsbereich ist beschädigt.'); }
      if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) throw new CorruptStorageError('Der gespeicherte Arbeitsbereich ist beschädigt.');
      backupInto(db, backups, `arbeitsbereich-v${version}-v${SCHEMA_VERSION}-${Date.now()}.sqlite`);
    }
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS assets (scope TEXT NOT NULL, id TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(scope,id));');
    const insert = db.prepare('INSERT OR REPLACE INTO entries(key, value) VALUES(?, ?)');
    for (const [key, value] of Object.entries(legacy)) if (typeof value === 'string' && key.startsWith('din-brief-studio.')) insert.run(key, value);
    if (legacyTable) db.exec('DROP TABLE workspace');
    db.exec(`PRAGMA user_version=${SCHEMA_VERSION}; COMMIT;`);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function moveAside(filename) {
  const broken = path.join(path.dirname(filename), `arbeitsbereich-defekt-${timestamp()}-${process.pid}.sqlite`);
  fs.renameSync(filename, broken);
  for (const suffix of ['-wal', '-shm']) {
    try { fs.renameSync(filename + suffix, broken + suffix); } catch { /* Begleitdatei fehlt. */ }
  }
  return broken;
}

function recover(filename, backups) {
  const broken = moveAside(filename);
  const candidates = listBackups(backups)
    .map(name => { try { return { name, time: fs.statSync(path.join(backups, name)).mtimeMs }; } catch { return null; } })
    .filter(Boolean).sort((a, b) => b.time - a.time);
  for (const { name } of candidates) {
    try {
      fs.copyFileSync(path.join(backups, name), filename);
      return { opened: openDatabase(filename, backups), recoveredFrom: { brokenFile: path.basename(broken), backup: name } };
    } catch {
      for (const suffix of ['', '-wal', '-shm']) { try { fs.rmSync(filename + suffix, { force: true }); } catch { /* weiter mit der nächsten Sicherung */ } }
    }
  }
  return { opened: openDatabase(filename, backups), recoveredFrom: { brokenFile: path.basename(broken), backup: null } };
}

function createStorage(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const filename = path.join(directory, DATABASE_NAME);
  const backups = path.join(directory, 'Sicherungen');
  let opened, recoveredFrom = null;
  try { opened = openDatabase(filename, backups); }
  catch (error) {
    if (!isCorruption(error) || !fs.existsSync(filename)) throw error;
    ({ opened, recoveredFrom } = recover(filename, backups));
  }
  const { db, cache } = opened;
  const upsert = db.prepare('INSERT INTO entries(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  const remove = db.prepare('DELETE FROM entries WHERE key=?');
  return {
    recoveredFrom,
    read: () => Object.fromEntries(cache),
    save(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ungültiger Arbeitsbereich.');
      const entries = Object.entries(value);
      if (entries.length > MAX_ENTRIES) throw new Error('Der Arbeitsbereich enthält zu viele Einträge.');
      const changed = [];
      for (const [key, item] of entries) {
        if (cache.get(key) === item) continue;
        validateEntry(key, item);
        changed.push([key, item]);
      }
      const removed = [...cache.keys()].filter(key => !Object.hasOwn(value, key));
      if (!changed.length && !removed.length) return;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const [key, item] of changed) upsert.run(key, item);
        for (const key of removed) remove.run(key);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      for (const [key, item] of changed) cache.set(key, item);
      for (const key of removed) cache.delete(key);
    },
    readAsset(scope,id) { validateAssetKey(scope,id);return db.prepare('SELECT data FROM assets WHERE scope=? AND id=?').get(scope,id)?.data || null; },
    writeAsset(scope,id,value) {
      validateAssetKey(scope,id);
      if(!(value instanceof Uint8Array)||!value.byteLength||value.byteLength>20*1024*1024)throw new Error('Eine Datei darf höchstens 20 MB groß sein.');
      const data=Buffer.from(value);
      if(crypto.createHash('sha256').update(data).digest('hex')!==id || !(data.subarray(0,5).toString()==='%PDF-' || data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || (data[0]===255&&data[1]===216&&data[2]===255)))throw new Error('Die Datei ist beschädigt oder hat ein nicht unterstütztes Format.');
      db.prepare('INSERT OR IGNORE INTO assets(scope,id,data) VALUES(?,?,?)').run(scope,id,data);return true;
    },
    pruneAssets(scope,keep) {
      if(!Array.isArray(keep)||keep.length>20000)throw new Error('Ungültige Dateiablage.');
      validateAssetKey(scope,'0'.repeat(64));for(const id of keep)validateAssetKey(scope,id);
      const retained=new Set(keep);
      const removeAsset=db.prepare('DELETE FROM assets WHERE scope=? AND id=?');
      db.exec('BEGIN IMMEDIATE');
      try{for(const {id} of db.prepare('SELECT id FROM assets WHERE scope=?').all(scope))if(!retained.has(id))removeAsset.run(scope,id);db.exec('COMMIT');}
      catch(error){db.exec('ROLLBACK');throw error;}
    },
    close: () => db.close(),
  };
}
module.exports = { createStorage, validateStorage, localDate };
