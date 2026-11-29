// Neue Version veröffentlichen: baut den Windows-Installer und lädt ihn samt latest.yml
// in das öffentliche Release-Repository hoch. Die installierten Apps finden das Update dort
// automatisch und installieren es beim nächsten Beenden.
//
// Ablauf (Windows, PowerShell, Projektordner):
//   1. Version erhöhen:            npm version patch   (oder minor/major)
//   2. Commit und Tag pushen:      git push --follow-tags origin HEAD
//   3. Token setzen (nur Sitzung): $env:GH_TOKEN = "<Fine-grained-Token für DIN-Brief-Studio>"
//   4. Veröffentlichen:            npm run release
// Optional: npm run release -- --ohne-tests  (überspringt npm run test:windows)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { publishFiles } from './publish-artifacts.mjs';

const fail = message => { console.error(`\n${message}`); process.exit(1); };
const run = (command, args) => spawnSync(command, args, { stdio: 'inherit', shell: true }).status === 0;
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const target = pkg.build?.publish?.[0];

if (process.platform !== 'win32') fail('Veröffentlichen ist nur unter Windows möglich, weil der Windows-Installer gebaut wird.');
if (!target?.owner || !target?.repo) fail('In package.json fehlt build.publish mit owner und repo.');
if (!process.env.GH_TOKEN) fail(`GH_TOKEN fehlt. Bitte einen Fine-grained-Token nur für ${target.owner}/${target.repo} mit „Contents: Read and write“ erstellen und in PowerShell setzen:\n  $env:GH_TOKEN = "..."`);

const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim();
if (status) fail('Es gibt nicht committete Änderungen. Bitte zuerst committen, damit die Veröffentlichung einem festen Stand entspricht.');

// Die Version muss neuer sein als die zuletzt veröffentlichte, sonst bekommen Nutzer kein Update.
const response = await fetch(`https://api.github.com/repos/${target.owner}/${target.repo}/releases/latest`, { headers: { 'User-Agent': 'DIN-Brief-Studio-Release' } }).catch(() => null);
if (response?.ok) {
  const latest = String((await response.json()).tag_name || '').replace(/^v/, '');
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  if (latest && !newer(pkg.version, latest)) fail(`Version ${pkg.version} ist nicht neuer als die veröffentlichte ${latest}. Bitte zuerst „npm version patch“ ausführen.`);
  console.log(`Zuletzt veröffentlicht: ${latest || 'keine'} → neu: ${pkg.version}`);
} else if (response && response.status !== 404) {
  fail(`Release-Repository ${target.owner}/${target.repo} ist nicht erreichbar (HTTP ${response.status}). Existiert es und ist es öffentlich?`);
} else if (!response) {
  fail('Keine Internetverbindung zu GitHub.');
} else {
  console.log(`Noch keine Veröffentlichung in ${target.owner}/${target.repo} – erste Version ${pkg.version}.`);
}

const uploadOnly = process.argv.includes('--nur-upload');
if (uploadOnly) {
  console.log('\n== Bereits gebauten Installer verwenden ==');
} else if (!process.argv.includes('--ohne-tests')) {
  console.log('\n== Windows-App prüfen (npm run test:windows) ==');
  if (!run('npm', ['run', 'test:windows'])) fail('Prüfungen fehlgeschlagen. Es wurde nichts veröffentlicht.');
} else if (!run('npm', ['run', 'desktop:pack'])) fail('Erstellen fehlgeschlagen.');

// --prepackaged führt den Build-Hook nicht erneut aus. Deshalb muss die
// Update-Konfiguration bereits in der geprüften App enthalten sein.
if (!uploadOnly) {
  let updateConfig;
  try { updateConfig = yaml.load(readFileSync('release/win-unpacked/resources/app-update.yml', 'utf8')); }
  catch { fail('In der gepackten Windows-App fehlt eine lesbare resources/app-update.yml. Es wurde nichts veröffentlicht.'); }
  if (updateConfig?.provider !== 'github' || updateConfig.owner !== target.owner || updateConfig.repo !== target.repo) {
    fail('Die Update-Konfiguration der gepackten Windows-App zeigt auf ein anderes Release-Ziel. Es wurde nichts veröffentlicht.');
  }
  console.log('\n== Installer ohne Upload erstellen ==');
  if (!run('npx', ['--no-install', 'electron-builder', '--win', 'nsis', '--x64', '--prepackaged', 'release/win-unpacked', '--publish', 'never'])) fail('Installer-Erstellung fehlgeschlagen. Es wurde nichts veröffentlicht.');
}
console.log('\n== Update-Konfiguration im fertigen Installer prüfen ==');
if (!run('npm', ['run', 'test:installer'])) fail('Installer-Prüfung fehlgeschlagen. Es wurde nichts veröffentlicht.');
const installer = `release/DIN-Brief-Studio-${pkg.version}-Windows-x64-Setup.exe`;
console.log('\n== Geprüfte Dateien unverändert veröffentlichen ==');
try { await publishFiles(pkg, [installer, `${installer}.blockmap`, 'release/latest.yml']); }
catch (error) { console.error(error.message); fail('Veröffentlichen fehlgeschlagen.'); }
// Zusätzlich das tatsächliche öffentliche Ergebnis kontrollieren.
const publishedResponse = await fetch(`https://api.github.com/repos/${target.owner}/${target.repo}/releases/latest?pruefung=${Date.now()}`, { headers: { 'User-Agent': 'DIN-Brief-Studio-Release', 'Cache-Control': 'no-cache' } }).catch(() => null);
const published = publishedResponse?.ok ? await publishedResponse.json() : null;
const expectedAssets = [installer.split('/').at(-1), `${installer.split('/').at(-1)}.blockmap`, 'latest.yml'];
if (!published || String(published.tag_name).replace(/^v/, '') !== pkg.version || published.draft || published.prerelease || !expectedAssets.every(name => published.assets?.some(asset => asset.name === name && asset.state === 'uploaded'))) {
  fail('Die Veröffentlichung konnte mit allen drei Dateien nicht öffentlich bestätigt werden. Bitte den Release-Status prüfen.');
}
console.log(`\nVersion ${pkg.version} ist veröffentlicht: https://github.com/${target.owner}/${target.repo}/releases`);
console.log('Installierte Apps laden das Update beim nächsten Start und installieren es beim Beenden.');
