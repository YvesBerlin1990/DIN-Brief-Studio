import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateAccountWorkspaces, ACCOUNT_MIGRATION_KEY } from '../src/renderer/scripts/library/account-migration.js';
import { createDocument, importDocument } from '../src/renderer/scripts/library/document-library.js';
import { createWorkspaceStorage } from '../src/renderer/scripts/library/workspace-storage.js';

const key = (name, scope) => `din-brief-studio.${name}.account.${scope}`;
const library = scope => key('library.v1', scope);
const letter = subject => createDocument({ subject, bodyText: 'Ausschließlich fiktive Prüfdaten.' });
const memory = values => ({ getItem: name => values[name] ?? null, setItem: (name, value) => { values[name] = value; }, keys: () => Object.keys(values), flush: async () => {} });

test('Einzelentwürfe und reine Sammlungen werden neben vorhandenen lokalen Briefen einmalig übernommen', async () => {
  const local = letter('Bereits lokal'), earlier = letter('Früheres Konto');
  const values = {
    [library('local')]: JSON.stringify([local]), [library('konto')]: JSON.stringify([earlier]),
    [key('v2', 'einzel')]: JSON.stringify({ subject: 'Einzelentwurf', closing: 'Viele Grüße' }),
    [key('personalWords.v1', 'woerter')]: JSON.stringify(['Prüfwort']),
    [key('snippets.v1', 'vorlagen')]: JSON.stringify([{ id: 'text', name: 'Fiktiver Text', text: 'Bitte antworten.' }]),
    [key('letterheads.v1', 'briefkopf')]: JSON.stringify([{ id: 'kopf', name: 'Fiktiver Kopf', letterhead: { enabled: true, title: 'Beispiel' } }]),
    [key('senderProfiles.v1', 'absender')]: JSON.stringify([{ id: 's', name: 'Fiktiver Absender' }]),
    [key('recipients.v1', 'empfaenger')]: JSON.stringify([{ id: 'r', name: 'Fiktiver Empfänger' }]),
  };
  const originals = { ...values }, storage = memory(values);
  const result = await migrateAccountWorkspaces(storage, {});
  assert.equal(result.migrated, 7); assert.equal(result.copied, 2); assert.deepEqual(result.failures, []);
  assert.deepEqual(JSON.parse(values[library('local')]).map(item => item.letter.subject), ['Bereits lokal', 'Früheres Konto', 'Einzelentwurf']);
  for (const [name, value] of Object.entries(originals)) if (name !== library('local')) assert.equal(values[name], value);
  for (const name of ['personalWords', 'snippets', 'letterheads', 'senderProfiles', 'recipients']) assert.equal(JSON.parse(values[key(name + '.v1', 'local')]).length, 1);
  const after = { ...values };
  assert.equal((await migrateAccountWorkspaces(storage, {})).migrated, 0);
  assert.deepEqual(values, after);
});

test('Beschädigte Brieflisten bekommen keinen Erfolgsmarker; andere Konten werden trotzdem übernommen', async () => {
  for (const raw of ['{ kaputt', 'null', '{}', JSON.stringify([{ id: 'defekt', title: 'Defekt', letter: {}, revisions: [{}] }])]) {
    const values = { [library('kaputt')]: raw, [library('gut')]: JSON.stringify([letter('Lesbarer Brief')]) };
    const result = await migrateAccountWorkspaces(memory(values), {});
    assert.equal(result.failures.length, 1); assert.equal(result.migrated, 1);
    assert.equal(values[library('kaputt')], raw);
    assert.deepEqual(JSON.parse(values[ACCOUNT_MIGRATION_KEY]), ['gut']);
    values[library('kaputt')] = JSON.stringify([letter('Reparierter Brief')]);
    assert.equal((await migrateAccountWorkspaces(memory(values), {})).migrated, 1);
    assert.equal(JSON.parse(values[library('local')]).length, 2);
  }
});

test('Beschädigte Sammlungen und Einzelentwürfe bleiben ohne Marker unverändert', async () => {
  for (const [name, raw] of [
    ['v2', '[]'], ['personalWords.v1', '[5]'], ['snippets.v1', '[{"id":"s","name":"Ohne Text"}]'],
    ['recipients.v1', '[{"id":"r","name":"A"},{"id":"r","name":"B"}]'], ['letterheads.v1', '{ kaputt'],
  ]) {
    const values = { [key(name, 'frueher')]: raw }, before = { ...values };
    const result = await migrateAccountWorkspaces(memory(values), {});
    assert.equal(result.failures.length, 1); assert.equal(result.migrated, 0);
    assert.deepEqual(values, before);
  }
});

test('Fehlende oder beschädigte Anlagen verhindern den Erfolgsmarker, erhalten Originale und erlauben einen neuen Versuch', async () => {
  const ref = { id: 'a'.repeat(64), name: 'fiktiv.pdf', type: 'application/pdf', size: 5, pages: 1 };
  const old = letter('Mit Anlage'); old.letter.attachmentFiles = [ref];
  const values = { [library('konto')]: JSON.stringify([old]) }, before = { ...values }, storage = memory(values);
  for (const assets of [{ get: async () => { throw Error('Datei fehlt'); } }, { get: async () => new Uint8Array([1]), put: async () => 'b'.repeat(64) }]) {
    assert.equal((await migrateAccountWorkspaces(storage, assets)).failures.length, 1);
    assert.deepEqual(values, before);
  }
  const assets = { get: async (id, scope) => { assert.equal(id, ref.id); assert.equal(scope, 'konto'); return new Uint8Array([1, 2]); }, put: async (bytes, scope) => { assert.equal(scope, 'local'); assert.equal(bytes.length, 2); return ref.id; } };
  assert.equal((await migrateAccountWorkspaces(storage, assets)).copied, 1);
});

test('Daten und Marker werden gemeinsam gespeichert; ein fehlgeschlagener Schreibvorgang bleibt ohne doppelte Briefe wiederholbar', async () => {
  let persisted = { [library('konto')]: JSON.stringify([letter('Wiederholbarer Brief')]) }, fail = true;
  const native = { loadStorage: async () => ({ ...persisted }), saveStorage: async data => { if (fail) throw Error('Datenträger voll'); persisted = { ...data }; } };
  const storage = await createWorkspaceStorage(native, null);
  await assert.rejects(migrateAccountWorkspaces(storage, {}), /Datenträger voll/);
  assert.equal(persisted[ACCOUNT_MIGRATION_KEY], undefined); assert.equal(persisted[library('local')], undefined);
  fail = false;
  await migrateAccountWorkspaces(storage, {});
  assert.equal(JSON.parse(persisted[library('local')]).length, 1);
  const restarted = await createWorkspaceStorage(native, null);
  assert.equal((await migrateAccountWorkspaces(restarted, {})).migrated, 0);
});

test('Bisherige Kopien werden erkannt, ein alter unvollständiger Erfolgsmarker unterdrückt die neue Übernahme nicht', async () => {
  const old = letter('Bereits kopiert'), previousCopy = importDocument(old);
  const values = {
    [library('konto')]: JSON.stringify([old]), [library('local')]: JSON.stringify([previousCopy]),
    'din-brief-studio.accountRescue.v1': '["konto","einzel","kaputt"]',
    [key('v2', 'einzel')]: JSON.stringify({ subject: 'Bisher übersehener Entwurf' }), [library('kaputt')]: '{ kaputt',
  };
  const result = await migrateAccountWorkspaces(memory(values), {});
  assert.equal(result.copied, 1); assert.equal(result.failures.length, 1);
  assert.equal(JSON.parse(values[library('local')])[0].id, previousCopy.id);
  assert.deepEqual(JSON.parse(values[ACCOUNT_MIGRATION_KEY]), ['konto', 'einzel']);
});

test('Während des Dateikopierens entstandene lokale Änderungen bleiben beim Zusammenführen erhalten', async () => {
  const old = letter('Früherer Brief'), current = letter('Neuer lokaler Brief');
  const values = { [library('konto')]: JSON.stringify([old]) };
  let loaded = false;
  await migrateAccountWorkspaces(memory(values), {}, {
    beforeCommit: async () => { values[library('local')] = JSON.stringify([current]); },
    onCommit: () => { loaded = true; assert.equal(JSON.parse(values[library('local')]).length, 2); },
  });
  assert.equal(loaded, true);
  assert.equal(JSON.parse(values[library('local')])[0].id, current.id);
});
