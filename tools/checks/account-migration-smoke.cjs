const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { PDFDocument } = require('pdf-lib');
const { createStorage } = require('../../src/main/storage.cjs');
const project = path.resolve(__dirname, '../..');

async function verifyAccountMigration(options) {
  const { createDocument } = await import(pathToFileURL(path.join(project, 'src/renderer/scripts/library/document-library.js')));
  const { ACCOUNT_MIGRATION_KEY } = await import(pathToFileURL(path.join(project, 'src/renderer/scripts/library/account-migration.js')));
  await fs.mkdir(path.join(project, 'tmp/account-migration'), { recursive: true });
  const profile = await fs.mkdtemp(path.join(project, 'tmp/account-migration/windows-'));
  const key = (name, scope) => `din-brief-studio.${name}.account.${scope}`;
  const library = scope => key('library.v1', scope);
  const letter = subject => ({ subject, bodyText: 'Dieser Brief enthält nur erfundene Prüfdaten.' });
  const pdf = await PDFDocument.create(); pdf.addPage();
  const bytes = new Uint8Array(await pdf.save()), id = createHash('sha256').update(bytes).digest('hex');
  const earlier = createDocument({ ...letter('Früherer Konto-Brief'), attachmentFiles: [{ id, name: 'fiktive-anlage.pdf', type: 'application/pdf', size: bytes.length, pages: 1 }] });
  const originals = {
    [library('konto')]: JSON.stringify([earlier]), [key('v2', 'einzel')]: JSON.stringify(letter('Früherer Einzelentwurf')),
    [key('personalWords.v1', 'woerter')]: '["Prüfwort"]',
    [key('snippets.v1', 'vorlagen')]: JSON.stringify([{ id: 's', name: 'Fiktive Vorlage', text: 'Bitte bestätigen.' }]),
    [key('letterheads.v1', 'vorlagen')]: JSON.stringify([{ id: 'h', name: 'Fiktiver Kopf', letterhead: { enabled: true, title: 'Beispiel' } }]),
    [key('recipients.v1', 'kontakte')]: JSON.stringify([{ id: 'r', name: 'Früherer Empfänger' }]),
    [library('kaputt')]: '{ kaputtes JSON',
  };
  const storage = createStorage(profile);
  storage.save({ ...originals, 'din-brief-studio.v2': JSON.stringify(letter('Vorhandener lokaler Einzelentwurf')), 'din-brief-studio.recipients.v1': '[{"id":"lokal","name":"Lokaler Empfänger"}]', 'din-brief-studio.accountRescue.v1': '["konto","einzel","kaputt"]' });
  storage.writeAsset('konto', id, bytes); storage.close();
  await fs.writeFile(path.join(profile, 'anmeldung.geschuetzt'), 'Fiktive Testdatei ohne Zugangsdaten');
  const launch = () => _electron.launch({ ...options, env: { ...options.env, DIN_BRIEF_TEST_PROFILE: profile } });
  const inspect = async (app, count, repaired) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
    const page = await app.firstWindow(); page.setDefaultTimeout(15000);
    await page.locator('#libraryPage').waitFor();
    await page.waitForFunction(async ({ marker, repaired }) => {
      const saved = await desktopBridge.loadStorage();
      const scopes = JSON.parse(saved[marker] || '[]');
      return scopes.length === (repaired ? 6 : 5) && (repaired || document.getElementById('storageWarningDialog').open);
    }, { marker: ACCOUNT_MIGRATION_KEY, repaired });
    await page.evaluate(() => globalThis.studioFlush());
    const saved = await page.evaluate(() => desktopBridge.loadStorage());
    const documents = JSON.parse(saved[library('local')]);
    assert.equal(documents.length, count);
    for (const subject of ['Vorhandener lokaler Einzelentwurf', 'Früherer Konto-Brief', 'Früherer Einzelentwurf']) assert.ok(documents.some(item => item.letter.subject === subject));
    for (const [name, value] of Object.entries(originals)) if (name !== library('kaputt')) assert.equal(saved[name], value);
    assert.deepEqual(JSON.parse(saved[key('personalWords.v1', 'local')]), ['Prüfwort']);
    assert.equal(JSON.parse(saved[key('letterheads.v1', 'local')]).length, 1);
    assert.ok(JSON.parse(saved[key('snippets.v1', 'local')]).some(item => item.name === 'Fiktive Vorlage'));
    const recipients = JSON.parse(saved[key('recipients.v1', 'local')]);
    assert.equal(recipients.length, 2); assert.ok(recipients.some(item => item.name === 'Lokaler Empfänger'));
    const copied = await page.evaluate(id => desktopBridge.readAsset('local', id), id);
    assert.deepEqual(new Uint8Array(copied), bytes);
    assert.equal(JSON.parse(saved[ACCOUNT_MIGRATION_KEY]).includes('kaputt'), repaired);
    if (!repaired) {
      assert.equal(saved[library('kaputt')], originals[library('kaputt')]);
      await page.locator('#storageWarningDialog [data-close-dialog]').click();
    }
    return documents.map(item => item.id);
  };
  const app = await launch();
  let firstIds;
  try { firstIds = await inspect(app, 3, false); } finally { await app.close(); }
  await assert.rejects(fs.access(path.join(profile, 'anmeldung.geschuetzt')));
  const repaired = createStorage(profile);
  repaired.save({ ...repaired.read(), [library('kaputt')]: JSON.stringify([createDocument(letter('Reparierter Konto-Brief'))]) });
  repaired.close();
  const second = await launch();
  let secondIds;
  try { secondIds = await inspect(second, 4, true); assert.deepEqual(secondIds.slice(0, 3), firstIds); } finally { await second.close(); }
  const third = await launch();
  try { assert.deepEqual(await inspect(third, 4, true), secondIds); } finally { await third.close(); }
  return { einzelentwuerfe: 'bestanden', sammlungenOhneBriefliste: 'bestanden', lokaleAltdaten: 'erhalten', anlagen: 'bestanden', beschaedigteQuelle: 'ohne Erfolgsmarker', reparaturUndNeustart: 'ohne Doppelungen' };
}

module.exports = { verifyAccountMigration };
