const asar = require('@electron/asar');
const path = require('node:path');

const RETIRED_MODULES = [
  'auth-client.js', 'auth-ui.js', 'cloud-auth.js', 'cloud-config.js', 'cloud-transport.js',
  'sync-manager.js', 'sync-data.js', 'account-ui.js', 'account-sync.css', 'secure-session.cjs',
];
const SESSION_API = /\b(?:loadSession|saveSession|cloudTestConfig)\b|studio:(?:load-session|save-session|cloud-test-config)\b/;

function inspectAppArchive(filename, expectedVersion, reader = asar) {
  const files = reader.listPackage(filename).map(name => name.replaceAll('\\', '/').replace(/^\//, ''));
  const pkg = JSON.parse(reader.extractFile(filename, 'package.json').toString('utf8'));
  if (pkg.version !== expectedVersion) throw new Error('Die App-Version im Installer stimmt nicht mit dem Quellstand überein.');
  for (const file of files) {
    if (!file.startsWith('node_modules/') && RETIRED_MODULES.includes(file.split('/').at(-1))) throw new Error('Das App-Archiv enthält ein früheres Konto-Modul: ' + file);
  }
  for (const file of ['src/main/main.cjs', 'src/main/local-only.cjs', 'src/preload/preload.cjs', 'src/renderer/app.js', 'src/renderer/scripts/library/account-migration.js']) {
    if (!files.includes(file)) throw new Error('Im App-Archiv fehlt: ' + file);
  }
  for (const file of ['src/preload/preload.cjs', 'src/main/main.cjs']) {
    if (SESSION_API.test(reader.extractFile(filename, path.normalize(file)).toString('utf8'))) throw new Error('Das App-Archiv enthält eine frühere Anmeldeschnittstelle: ' + file);
  }
  return { appVersion: pkg.version, kontoModule: 'nicht enthalten', anmeldeschnittstellen: 'nicht enthalten' };
}

module.exports = { inspectAppArchive };
