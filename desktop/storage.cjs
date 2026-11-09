const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function validateAssetKey(scope,id) {
  if(typeof scope !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(scope) || typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))throw new Error('Ungültige Dateiablage.');
}

function validateStorage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ungültiger Arbeitsbereich.');
  const entries = Object.entries(value);
  if (entries.length > 2000 || Buffer.byteLength(JSON.stringify(value)) > 32 * 1024 * 1024) throw new Error('Der Arbeitsbereich ist zu groß.');
  for (const [key, item] of entries) {
    if (!key.startsWith('din-brief-studio.') || key.length > 240 || typeof item !== 'string') throw new Error('Ungültiger Speichereintrag.');
  }
  return value;
}

function createStorage(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'arbeitsbereich.sqlite'));
  const schemaVersion=db.prepare('PRAGMA user_version').get().user_version;
  if(schemaVersion>2){db.close();throw new Error('Dieser Arbeitsbereich benötigt eine neuere Programmversion.');}
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);');
  const read = () => JSON.parse(db.prepare('SELECT payload FROM workspace WHERE id=1').get()?.payload || '{}');
  const backups = path.join(directory, 'Sicherungen');
  if (db.prepare('SELECT id FROM workspace WHERE id=1').get()) {
    fs.mkdirSync(backups, { recursive: true });
    const date = new Date().toISOString().slice(0, 10);
    const filename = path.join(backups, `arbeitsbereich-${date}.sqlite`);
    if(schemaVersion<2)db.prepare('VACUUM INTO ?').run(path.join(backups,`arbeitsbereich-v${schemaVersion}-v2-${Date.now()}.sqlite`));
    if (!fs.existsSync(filename)) db.prepare('VACUUM INTO ?').run(filename);
    const old = fs.readdirSync(backups).filter(name => /^arbeitsbereich-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name)).sort().slice(0, -7);
    for (const name of old) fs.unlinkSync(path.join(backups, name));
  }
  db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS assets (scope TEXT NOT NULL, id TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(scope,id)); PRAGMA user_version=2; COMMIT;');
  return {
    read,
    save(value) {
      validateStorage(value);
      db.prepare('INSERT INTO workspace(id,payload,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at').run(JSON.stringify(value), new Date().toISOString());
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
      db.exec('BEGIN IMMEDIATE');
      try{for(const {id} of db.prepare('SELECT id FROM assets WHERE scope=?').all(scope))if(!retained.has(id))db.prepare('DELETE FROM assets WHERE scope=? AND id=?').run(scope,id);db.exec('COMMIT');}
      catch(error){db.exec('ROLLBACK');throw error;}
    },
    close: () => db.close(),
  };
}
module.exports = { createStorage, validateStorage };
