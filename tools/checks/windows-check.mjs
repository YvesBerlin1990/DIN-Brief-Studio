// Vollständige Windows-Prüfung auf dem eigenen PC (kostenlos, ohne GitHub-Actions-Minuten).
// Erstellt die App (release/win-unpacked) und startet alle Prüfungen mit der echten DIN-Brief-Studio.exe.
// Aufruf:  npm run test:windows            (mit neuem Build)
//          npm run test:windows -- --ohne-build   (vorhandene release/win-unpacked verwenden)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import yaml from 'js-yaml';

if (process.platform !== 'win32') {
  console.error('Diese Prüfung startet die Windows-App und läuft nur unter Windows.');
  process.exit(1);
}
const npm = (...args) => spawnSync('npm', ['run', ...args], { stdio: 'inherit', shell: true }).status === 0;

if (!process.argv.includes('--ohne-build')) {
  console.log('\n== Windows-App erstellen ==');
  if (!npm('desktop:pack')) { console.error('\nErstellen fehlgeschlagen. Die Prüfungen wurden nicht gestartet.'); process.exit(1); }
}
if (!existsSync('release/win-unpacked/DIN-Brief Studio.exe')) {
  console.error('release/win-unpacked/DIN-Brief Studio.exe fehlt. Bitte ohne --ohne-build starten.');
  process.exit(1);
}
try {
  const target = JSON.parse(readFileSync('package.json', 'utf8')).build.publish[0];
  const config = yaml.load(readFileSync('release/win-unpacked/resources/app-update.yml', 'utf8'));
  if (config?.provider !== 'github' || config.owner !== target.owner || config.repo !== target.repo) throw new Error('Falsches Update-Ziel.');
  console.log('Update-Konfiguration der gepackten Windows-App geprüft.');
} catch {
  console.error('resources/app-update.yml fehlt oder enthält ein falsches Update-Ziel. Bitte die Windows-App neu erstellen.');
  process.exit(1);
}

const checks = [
  ['Grundfunktionen, Dateidialoge, PDF und Word', 'test:desktop:packaged'],
  ['Meine Briefe und Navigation', 'test:navigation:packaged'],
  ['Briefübersicht und Briefauszug', 'test:library-layout:packaged'],
  ['Vorlagen und Textbausteine', 'test:templates:packaged'],
  ['Brief anlegen und fertigstellen', 'test:creation:packaged'],
  ['Adresseingabe', 'test:addresses:packaged'],
  ['Briefformen und lange Anschriften', 'test:standards:packaged'],
  ['Mehrseitige Briefe', 'test:pagination:packaged'],
  ['PDF-Text und Schriften', 'test:pdf-copy:packaged'],
  ['Schrift, Listen und Rechtschreibung', 'test:text:packaged'],
  ['Anlagen, Briefkopf und Unterschrift', 'test:assets:packaged'],
  ['Fassungen, Papierkorb und Sicherung', 'test:recovery:packaged'],
  ['Ablage und Erinnerungen', 'test:filing:packaged'],
];
const results = [];
for (const [label, script] of checks) {
  console.log(`\n== ${label} (${script}) ==`);
  const started = Date.now();
  results.push({ label, ok: npm(script), seconds: Math.round((Date.now() - started) / 1000) });
  if (!results.at(-1).ok) break;
}
console.log('\n== Ergebnis ==');
for (const { label, ok, seconds } of results) console.log(`${ok ? 'OK    ' : 'FEHLER'}  ${label} (${seconds} s)`);
const failed = results.filter(result => !result.ok).length;
console.log(failed ? `\n${failed} von ${results.length} Prüfungen fehlgeschlagen.` : `\nAlle ${results.length} Prüfungen bestanden.`);
process.exit(failed ? 1 : 0);
