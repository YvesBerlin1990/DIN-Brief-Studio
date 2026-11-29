// Neue Version veröffentlichen: baut den Windows-Installer und lädt ihn samt latest.yml
// in das öffentliche Release-Repository hoch. Die installierten Apps finden das Update dort
// automatisch und installieren es beim nächsten Beenden.
//
// Ablauf (Windows, PowerShell, Projektordner):
//   1. Version erhöhen:            npm version patch   (oder minor/major)
//   2. Token setzen (nur Sitzung): $env:GH_TOKEN = "<Fine-grained-Token für DIN-Brief-Studio-Releases>"
//   3. Veröffentlichen:            npm run release
// Optional: npm run release -- --ohne-tests  (überspringt npm run test:windows)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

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

if (!process.argv.includes('--ohne-tests')) {
  console.log('\n== Windows-App prüfen (npm run test:windows) ==');
  if (!run('npm', ['run', 'test:windows'])) fail('Prüfungen fehlgeschlagen. Es wurde nichts veröffentlicht.');
} else if (!run('npm', ['run', 'desktop:pack'])) fail('Erstellen fehlgeschlagen.');

console.log('\n== Installer erstellen und veröffentlichen ==');
if (!run('npx', ['--no-install', 'electron-builder', '--win', 'nsis', '--x64', '--prepackaged', 'release/win-unpacked', '--publish', 'always'])) fail('Veröffentlichen fehlgeschlagen.');
console.log(`\nVersion ${pkg.version} ist veröffentlicht: https://github.com/${target.owner}/${target.repo}/releases`);
console.log('Installierte Apps laden das Update beim nächsten Start und installieren es beim Beenden.');
