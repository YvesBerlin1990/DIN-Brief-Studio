// Auch --dir-Builds brauchen diese Datei, bevor daraus mit --prepackaged
// ein Installer entsteht. Zugangsschlüssel gehören niemals in die App.
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { dump } = require('js-yaml');

module.exports = async function prepareUpdateConfig(context) {
  if (context.electronPlatformName !== 'win32') return;
  const target = context.packager.config.publish?.[0];
  if (target?.provider !== 'github' || !target.owner || !target.repo) {
    throw new Error('Für Windows-Updates fehlt das GitHub-Ziel in build.publish.');
  }
  const resources = context.packager.getResourcesDir(context.appOutDir);
  // Nur öffentliche Angaben übernehmen, auch wenn später weitere Optionen
  // für die Veröffentlichung hinzukommen.
  const config = {
    provider: 'github',
    owner: target.owner,
    repo: target.repo,
    updaterCacheDirName: context.packager.appInfo.updaterCacheDirName,
  };
  await mkdir(resources, { recursive: true });
  await writeFile(join(resources, 'app-update.yml'), dump(config), 'utf8');
  console.log('Update-Konfiguration in die gepackte Windows-App geschrieben.');
};
