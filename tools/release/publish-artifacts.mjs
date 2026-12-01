import { spawnSync } from 'node:child_process';
import { basename, resolve } from 'node:path';
import { readFileSync, statSync } from 'node:fs';

// Versionshinweise für den GitHub-Release. Eigener Text kommt optional aus
// RELEASE_NOTES_DATEI (Pfad zu einer Text- oder Markdown-Datei) oder RELEASE_NOTES
// (Text direkt). Der Hinweis zum einmaligen manuellen Wechsel betrifft nur 0.11.x,
// weil erst ab 0.11.0 automatische Updates eingebaut sind.
export function releaseNotes(version, env = process.env, readText = file => readFileSync(file, 'utf8')) {
  const parts = [];
  if (env.RELEASE_NOTES_DATEI) {
    let text;
    try { text = readText(env.RELEASE_NOTES_DATEI); }
    catch (error) { throw new Error(`Die Datei mit den Versionshinweisen (RELEASE_NOTES_DATEI) ist nicht lesbar: ${error.message}`); }
    if (text.trim()) parts.push(text.trim());
  } else if (env.RELEASE_NOTES?.trim()) {
    parts.push(env.RELEASE_NOTES.trim());
  }
  parts.push(`Windows-Version ${version} von DIN-Brief Studio. Installierte Apps laden das Update automatisch und installieren es beim Beenden.`);
  if (/^0\.11\./.test(version)) parts.push('Versionen bis 0.10.2 haben noch keine automatischen Updates: bitte einmal manuell durch diesen Installer ersetzen.');
  return parts.join('\n\n');
}

// gh verwendet GH_TOKEN direkt aus der Sitzung, niemals als Befehlsargument.
// Der Entwurf wird erst veröffentlicht, wenn alle geprüften Dateien vorhanden sind.
export async function publishFiles(pkg, files, runCommand = spawnSync, notes = releaseNotes(pkg.version)) {
  const target = pkg.build.publish[0];
  const repo = `${target.owner}/${target.repo}`;
  const tag = `v${pkg.version}`;
  const artifacts = files.map(file => resolve(file));
  const executable = process.platform === 'win32' ? 'gh.exe' : 'gh';
  const viewArgs = ['release', 'view', tag, '--repo', repo, '--json', 'isDraft,assets'];
  const execute = (args, capture = false) => {
    const result = runCommand(executable, args, { windowsHide: true, ...(capture ? { encoding: 'utf8', maxBuffer: 1024 * 1024 } : { stdio: 'inherit' }) });
    if (result.error) throw new Error('GitHub CLI konnte nicht gestartet werden: ' + result.error.message);
    if (result.status !== 0) throw new Error(capture ? result.stderr.trim() : 'GitHub CLI hat den Veröffentlichungsschritt abgebrochen.');
    return result.stdout;
  };
  const existing = runCommand(executable, viewArgs, { encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 });
  if (existing.error) throw new Error('GitHub CLI fehlt oder ist nicht ausführbar.');
  if (existing.status === 0) {
    if (!JSON.parse(existing.stdout).isDraft) throw new Error('Diese Version ist bereits veröffentlicht und wird nicht überschrieben.');
    execute(['release', 'upload', tag, ...artifacts, '--repo', repo, '--clobber']);
  } else if (/release not found|HTTP 404|Not Found/i.test(existing.stderr)) {
    execute(['release', 'create', tag, ...artifacts, '--repo', repo, '--verify-tag', '--draft', '--title', `DIN-Brief Studio ${pkg.version}`, '--notes', notes]);
  } else {
    throw new Error(existing.stderr.trim());
  }
  const draft = JSON.parse(execute(viewArgs, true));
  if (!draft.isDraft || !artifacts.every(file => draft.assets?.some(asset => asset.name === basename(file) && asset.size === statSync(file).size))) {
    throw new Error('Der Release-Entwurf enthält nicht alle geprüften Dateien in der erwarteten Größe.');
  }
  console.log('Alle drei geprüften Dateien im Release-Entwurf bestätigt.');
  execute(['release', 'edit', tag, '--repo', repo, '--draft=false', '--latest']);
}
