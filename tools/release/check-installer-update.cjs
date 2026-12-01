// Entpackt nur Prüfdaten; der Installer wird dabei nicht ausgeführt.
const fs = require('node:fs/promises');
const { createReadStream, existsSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const yaml = require('js-yaml');
const { inspectAppArchive } = require('./inspect-app-archive.cjs');
const project = path.resolve(__dirname, '../..');

// NSIS-Installer lassen sich nur mit dem vollständigen 7-Zip (7z.exe samt 7z.dll) öffnen;
// das eigenständige 7za (z. B. aus 7zip-bin) kennt das NSIS-Format nicht. Verwendet wird
// das 7-Zip aus der direkt deklarierten Entwicklungsabhängigkeit electron-winstaller,
// ersatzweise ein mit SEVEN_ZIP_PFAD angegebenes oder ein installiertes 7-Zip.
function findSevenZip() {
  const candidates = [];
  if (process.env.SEVEN_ZIP_PFAD) candidates.push(process.env.SEVEN_ZIP_PFAD);
  try { candidates.push(path.join(path.dirname(require.resolve('electron-winstaller/package.json', { paths: [project] })), 'vendor', '7z.exe')); }
  catch { /* Paket fehlt, weiter mit den übrigen Fundorten */ }
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) if (base) candidates.push(path.join(base, '7-Zip', '7z.exe'));
  const found = candidates.find(file => existsSync(file) && (path.basename(file).toLowerCase() !== '7z.exe' || existsSync(path.join(path.dirname(file), '7z.dll'))));
  if (found) return found;
  throw new Error('7-Zip (7z.exe mit 7z.dll) wurde nicht gefunden. Bitte „npm ci“ ausführen (liefert electron-winstaller mit 7-Zip), 7-Zip installieren oder den Pfad zu 7z.exe in SEVEN_ZIP_PFAD angeben. Geprüft: ' + (candidates.join(', ') || 'keine Fundorte'));
}

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'));
  const target = pkg.build.publish[0];
  const filename = pkg.build.artifactName.replaceAll('${version}', pkg.version).replaceAll('${arch}', 'x64').replaceAll('${ext}', 'exe');
  const installer = path.resolve(process.argv[2] || path.join(project, 'release', filename));
  const sevenZip = findSevenZip();
  const archive = args => {
    const result = spawnSync(sevenZip, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error('Installer konnte nicht entpackt werden: ' + (result.error?.message || result.stderr.trim()));
    return result.stdout;
  };
  const entries = file => archive(['l', '-slt', file]).split(/\r?\n/).filter(line => line.startsWith('Path = ')).map(line => line.slice(7));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'din-brief-installer-'));
  try {
    const payloads = entries(installer).filter(entry => /(^|[\\/])app-64\.7z$/.test(entry));
    if (payloads.length !== 1) throw new Error('Der Installer enthält kein eindeutiges Windows-x64-App-Paket.');
    archive(['e', installer, payloads[0], '-o' + directory, '-y']);
    const payload = path.join(directory, 'app-64.7z');
    const configs = entries(payload).filter(entry => entry.replaceAll('\\', '/') === 'resources/app-update.yml');
    if (configs.length !== 1) throw new Error('Im fertigen Installer fehlt resources/app-update.yml.');
    const configDir = path.join(directory, 'konfiguration');
    archive(['e', payload, configs[0], '-o' + configDir, '-y']);
    const config = yaml.load(await fs.readFile(path.join(configDir, 'app-update.yml'), 'utf8'));
    if (config?.provider !== 'github' || config.owner !== target.owner || config.repo !== target.repo) {
      throw new Error('Die Update-Konfiguration im Installer enthält ein falsches Release-Ziel.');
    }
    if (Object.keys(config).some(key => /token|password|secret/i.test(key))) {
      throw new Error('Die Update-Konfiguration enthält eine unzulässige Zugangsschlüssel-Option.');
    }
    const appArchives = entries(payload).filter(entry => entry.replaceAll('\\', '/') === 'resources/app.asar');
    if (appArchives.length !== 1) throw new Error('Der Installer enthält kein eindeutiges App-Archiv.');
    archive(['e', payload, appArchives[0], '-o' + directory, '-y']);
    const appResult = inspectAppArchive(path.join(directory, 'app.asar'), pkg.version);
    const metadata = yaml.load(await fs.readFile(path.join(path.dirname(installer), 'latest.yml'), 'utf8'));
    const file = metadata.files?.find(entry => entry.url === path.basename(installer));
    if (metadata.version !== pkg.version || metadata.path !== path.basename(installer) || !file) {
      throw new Error('Version oder Installer-Dateiname in latest.yml stimmen nicht.');
    }
    const hash = createHash('sha512');
    for await (const chunk of createReadStream(installer)) hash.update(chunk);
    if (hash.digest('base64') !== file.sha512) throw new Error('Die Installer-Prüfsumme stimmt nicht mit latest.yml überein.');
    if ((await fs.stat(installer + '.blockmap')).size === 0) throw new Error('Die Blockmap des Installers ist leer.');
    console.log(JSON.stringify({ installer: path.basename(installer), version: pkg.version, ...appResult, updateKonfiguration: 'resources/app-update.yml', repository: config.owner + '/' + config.repo, latestYml: 'geprüft', sha512: 'geprüft', blockmap: 'vorhanden', ergebnis: 'bestanden' }));
  } finally {
    const prefix = path.join(path.resolve(os.tmpdir()), 'din-brief-installer-');
    if (!path.resolve(directory).startsWith(prefix)) throw new Error('Unerwarteter temporärer Prüfpfad.');
    await fs.rm(directory, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
