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
// Optional: eigene Versionshinweise mit $env:RELEASE_NOTES_DATEI = "pfad\zur\datei.md"
//           oder $env:RELEASE_NOTES = "Text" (siehe publish-artifacts.mjs).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { publishFiles, releaseNotes } from './publish-artifacts.mjs';

const fail = message => { console.error(`\n${message}`); process.exit(1); };
const run = (command, args) => spawnSync(command, args, { stdio: 'inherit', shell: true }).status === 0;
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const target = pkg.build?.publish?.[0];

if (process.platform !== 'win32') fail('Veröffentlichen ist nur unter Windows möglich, weil der Windows-Installer gebaut wird.');
if (!target?.owner || !target?.repo) fail('In package.json fehlt build.publish mit owner und repo.');
if (!process.env.GH_TOKEN) fail(`GH_TOKEN fehlt. Bitte einen Fine-grained-Token nur für ${target.owner}/${target.repo} mit „Contents: Read and write“ erstellen und in PowerShell setzen:\n  $env:GH_TOKEN = "..."`);

// Versionshinweise vor dem langen Build prüfen, damit eine fehlende Datei früh auffällt.
let notes;
try { notes = releaseNotes(pkg.version); } catch (error) { fail(error.message); }

const git = args => {
  const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  if (result.error) fail('Git konnte nicht gestartet werden: ' + result.error.message);
  return { ok: result.status === 0, out: (result.stdout || '').trim(), err: (result.stderr || '').trim() };
};
const status = git(['status', '--porcelain']);
if (!status.ok) fail('Der Git-Status konnte nicht gelesen werden. Bitte im Projektordner ausführen.');
if (status.out) fail('Es gibt nicht committete Änderungen. Bitte zuerst committen, damit die Veröffentlichung einem festen Stand entspricht.');

// Der veröffentlichte Installer muss genau dem getaggten und gepushten Stand entsprechen.
const tag = `v${pkg.version}`;
const head = git(['rev-parse', 'HEAD']).out;
const localTag = git(['rev-parse', '-q', '--verify', `refs/tags/${tag}^{commit}`]);
if (!localTag.ok) fail(`Das Tag ${tag} fehlt. Bitte die Version mit „npm version patch“ (oder minor/major) erhöhen; dabei entsteht das Tag.`);
if (localTag.out !== head) fail(`Das Tag ${tag} zeigt nicht auf den aktuellen Stand (HEAD). Bitte den getaggten Stand auschecken oder eine neue Version anlegen.`);
const branch = git(['symbolic-ref', '-q', '--short', 'HEAD']);
if (!branch.ok || !branch.out) fail('Es ist kein Branch ausgecheckt. Bitte auf dem Branch veröffentlichen, auf dem die Version committet wurde.');
const remote = git(['ls-remote', 'origin', `refs/heads/${branch.out}`, `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
if (!remote.ok) fail(`Das Git-Repository „origin“ ist nicht erreichbar:\n${remote.err}`);
const remoteRefs = new Map(remote.out.split(/\r?\n/).filter(Boolean).map(line => { const [sha, ref] = line.split(/\s+/); return [ref, sha]; }));
if (remoteRefs.get(`refs/heads/${branch.out}`) !== head) fail(`Der aktuelle Stand ist noch nicht vollständig nach origin/${branch.out} gepusht. Bitte zuerst ausführen:\n  git push --follow-tags origin HEAD`);
const remoteTag = remoteRefs.get(`refs/tags/${tag}^{}`) || remoteRefs.get(`refs/tags/${tag}`);
if (!remoteTag) fail(`Das Tag ${tag} ist noch nicht gepusht. Bitte zuerst ausführen:\n  git push --follow-tags origin HEAD`);
if (remoteTag !== head) fail(`Das Tag ${tag} auf origin zeigt auf einen anderen Stand als HEAD. Bitte das Tag prüfen; ein bereits gepushtes Tag wird nicht automatisch verschoben.`);
console.log(`Tag ${tag} zeigt auf HEAD und ist mit origin/${branch.out} gepusht.`);

// Installierte Apps fragen GitHub ohne Anmeldung nach Updates. Ein privates Repository
// antwortet dann mit 404 – genauso wie ein öffentliches ohne Veröffentlichung. Deshalb
// zuerst prüfen, ob das Repository selbst ohne Anmeldung sichtbar ist.
const headers = { 'User-Agent': 'DIN-Brief-Studio-Release', Accept: 'application/vnd.github+json' };
const repoResponse = await fetch(`https://api.github.com/repos/${target.owner}/${target.repo}`, { headers }).catch(() => null);
if (!repoResponse) fail('Keine Internetverbindung zu GitHub.');
if (repoResponse.status === 404) fail(`Das Release-Repository ${target.owner}/${target.repo} ist ohne Anmeldung nicht erreichbar (privat oder nicht vorhanden). Es muss öffentlich sein, damit installierte Apps Updates finden. Es wurde nichts veröffentlicht.`);
if (!repoResponse.ok) fail(`Release-Repository ${target.owner}/${target.repo} ist nicht erreichbar (HTTP ${repoResponse.status}). Bitte später erneut versuchen.`);
if ((await repoResponse.json()).private) fail(`Das Release-Repository ${target.owner}/${target.repo} ist privat. Es muss öffentlich sein, damit installierte Apps Updates finden.`);

// Die Version muss neuer sein als die zuletzt veröffentlichte, sonst bekommen Nutzer kein Update.
const response = await fetch(`https://api.github.com/repos/${target.owner}/${target.repo}/releases/latest`, { headers }).catch(() => null);
if (!response) fail('Keine Internetverbindung zu GitHub.');
if (response.ok) {
  const latest = String((await response.json()).tag_name || '').replace(/^v/, '');
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  if (latest && !newer(pkg.version, latest)) fail(`Version ${pkg.version} ist nicht neuer als die veröffentlichte ${latest}. Bitte zuerst „npm version patch“ ausführen.`);
  console.log(`Zuletzt veröffentlicht: ${latest || 'keine'} → neu: ${pkg.version}`);
} else if (response.status === 404) {
  // Das Repository ist öffentlich erreichbar (oben geprüft), hat aber noch keinen Release.
  console.log(`Noch keine Veröffentlichung in ${target.owner}/${target.repo} – erste Version ${pkg.version}.`);
} else {
  fail(`Die letzte Veröffentlichung in ${target.owner}/${target.repo} konnte nicht abgefragt werden (HTTP ${response.status}). Bitte später erneut versuchen.`);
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
try { await publishFiles(pkg, [installer, `${installer}.blockmap`, 'release/latest.yml'], undefined, notes); }
catch (error) { console.error(error.message); fail('Veröffentlichen fehlgeschlagen.'); }
// Zusätzlich das tatsächliche öffentliche Ergebnis kontrollieren.
const publishedResponse = await fetch(`https://api.github.com/repos/${target.owner}/${target.repo}/releases/latest?pruefung=${Date.now()}`, { headers: { ...headers, 'Cache-Control': 'no-cache' } }).catch(() => null);
const published = publishedResponse?.ok ? await publishedResponse.json() : null;
const expectedAssets = [installer.split('/').at(-1), `${installer.split('/').at(-1)}.blockmap`, 'latest.yml'];
if (!published || String(published.tag_name).replace(/^v/, '') !== pkg.version || published.draft || published.prerelease || !expectedAssets.every(name => published.assets?.some(asset => asset.name === name && asset.state === 'uploaded'))) {
  fail('Die Veröffentlichung konnte mit allen drei Dateien nicht öffentlich bestätigt werden. Bitte den Release-Status prüfen.');
}
console.log(`\nVersion ${pkg.version} ist veröffentlicht: https://github.com/${target.owner}/${target.repo}/releases`);
console.log('Installierte Apps laden das Update beim nächsten Start und installieren es beim Beenden.');
