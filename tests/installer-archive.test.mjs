import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
const require = createRequire(import.meta.url);
const asar = require('@electron/asar');
const { inspectAppArchive } = require('../tools/release/inspect-app-archive.cjs');

async function fixture(t, changes = {}) {
  await mkdir('tmp', { recursive: true });
  const directory = await mkdtemp(join('tmp', 'installer-archive-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const entries = {
    'package.json': JSON.stringify({ version: '0.11.0' }), 'src/main/main.cjs': '', 'src/main/local-only.cjs': '',
    'src/preload/preload.cjs': '', 'src/renderer/app.js': '', 'src/renderer/scripts/library/account-migration.js': '', ...changes,
  };
  for (const [file, text] of Object.entries(entries)) {
    if (text === null) continue;
    const filename = join(directory, 'source', file);
    await mkdir(dirname(filename), { recursive: true }); await writeFile(filename, text);
  }
  const archive = join(directory, 'app.asar');
  await asar.createPackage(join(directory, 'source'), archive);
  return archive;
}

test('Die Installerprüfung liest die tatsächliche App-Version und die lokalen Module aus app.asar', async t => {
  assert.equal(inspectAppArchive(await fixture(t), '0.11.0').appVersion, '0.11.0');
  assert.throws(() => inspectAppArchive('unused', '0.12.0', { listPackage: () => [], extractFile: () => Buffer.from('{"version":"0.11.0"}') }), /App-Version/);
});

test('Frühere Kontomodule in alten und neuen Pfaden lassen die Archivprüfung fehlschlagen', async t => {
  for (const file of ['public/auth-client.js', 'src/renderer/scripts/library/cloud-transport.js', 'desktop/secure-session.cjs', 'src/main/secure-session.cjs']) {
    assert.throws(() => inspectAppArchive('unused', '0.11.0', { listPackage: () => ['/package.json', '/' + file], extractFile: () => Buffer.from('{"version":"0.11.0"}') }), /Konto-Modul/);
  }
  const archive = await fixture(t, { 'src/renderer/cloud-config.js': 'früheres Modul' });
  assert.throws(() => inspectAppArchive(archive, '0.11.0'), /Konto-Modul/);
});

test('Anmeldeschnittstellen und fehlende Schutzmodule werden im tatsächlichen Archiv erkannt', async t => {
  for (const code of ['loadSession: () => {}', 'ipcMain.handle("studio:save-session", () => {})', 'cloudTestConfig: () => {}']) {
    const archive = await fixture(t, { 'src/preload/preload.cjs': code });
    assert.throws(() => inspectAppArchive(archive, '0.11.0'), /Anmeldeschnittstelle/);
  }
  const archive = await fixture(t, { 'src/main/local-only.cjs': null });
  assert.throws(() => inspectAppArchive(archive, '0.11.0'), /fehlt/);
});
