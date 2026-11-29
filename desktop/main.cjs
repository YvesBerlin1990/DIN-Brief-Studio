const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, clipboard, session, safeStorage } = require('electron');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { createStorage } = require('./storage.cjs');
const { createSessionStorage } = require('./secure-session.cjs');
const { createUpdates } = require('./updates.cjs');
const testCloud = process.env.DIN_BRIEF_TEST_PROFILE && process.env.DIN_BRIEF_TEST_EMULATORS ? JSON.parse(process.env.DIN_BRIEF_TEST_EMULATORS) : null;
if(testCloud && ['auth','firestore','storage'].some(key=>!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(testCloud[key]||'')))throw new Error('Ungültige Testumgebung.');

const origin = 'studio://app';
const root = path.resolve(__dirname, '../public');
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://firebasestorage.googleapis.com "+(testCloud?Object.values(testCloud).join(' '):'')+"; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
const FILE_LIMIT = 128 * 1024 * 1024;
const CLOSE_TIMEOUT = 8000;
const TEMP_MAX_AGE = 24 * 60 * 60 * 1000;
app.setAppUserModelId('de.dinbrief.studio');
protocol.registerSchemesAsPrivileged([{ scheme: 'studio', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setName('DIN-Brief Studio');
app.setPath('userData', process.env.DIN_BRIEF_TEST_PROFILE ? path.resolve(process.env.DIN_BRIEF_TEST_PROFILE) : path.join(app.getPath('appData'), 'DIN-Brief Studio'));
let window;
let updates;
let storage;
let allowClose = false;
let closing = false;
let rendererReady = false;
let pendingOpenPath = openPathFrom(process.argv, process.cwd());

function trusted(event) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || !event.senderFrame.url.startsWith(`${origin}/`)) throw new Error('Zugriff verweigert.');
}
function handle(channel, callback) {
  ipcMain.handle(channel, async (event, value) => { trusted(event); return callback(value); });
}
function bytesOf(value) {
  if (!(value instanceof Uint8Array) || !value.byteLength || value.byteLength > FILE_LIMIT) throw new Error('Ungültige Datei oder Datei zu groß (maximal 128 MB).');
  return Buffer.from(value);
}
const stripBom = text => text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
const isLetterFile = filename => /\.(dinbrief|json)$/i.test(filename);
async function readLetterFile(filename) {
  if (!isLetterFile(filename)) throw new Error('Bitte eine Briefdatei (.dinbrief) oder eine Sicherung (.json) wählen.');
  const stat = await fs.stat(filename);
  if (!stat.isFile()) throw new Error('Die Datei wurde nicht gefunden.');
  if (stat.size > FILE_LIMIT) throw new Error('Die Datei ist zu groß (maximal 128 MB).');
  return { name: path.basename(filename), text: stripBom(await fs.readFile(filename, 'utf8')) };
}
function openPathFrom(argv, workingDirectory) {
  for (const arg of (argv || []).slice(1)) {
    if (typeof arg !== 'string' || arg.startsWith('-') || !isLetterFile(arg)) continue;
    const filename = path.resolve(workingDirectory || process.cwd(), arg);
    try { if (fsSync.statSync(filename).isFile()) return filename; } catch { /* kein gültiger Pfad */ }
  }
  return null;
}
async function deliverOpenFile(filename) {
  if (!window || !rendererReady) { pendingOpenPath = filename; return; }
  try { window.webContents.send('studio:open-file-request', await readLetterFile(filename)); }
  catch (error) { void dialog.showMessageBox(window, { type: 'error', title: 'Öffnen fehlgeschlagen', message: 'Die Datei konnte nicht geöffnet werden.', detail: error.message, buttons: ['OK'] }); }
}
function fileErrorMessage(error) {
  switch (error?.code) {
    case 'EBUSY': return 'Die Datei ist gerade in einem anderen Programm geöffnet. Bitte dort schließen und erneut speichern.';
    case 'EPERM': case 'EACCES': return 'Keine Berechtigung, hier zu speichern. Bitte einen anderen Ordner wählen oder die Datei in anderen Programmen schließen.';
    case 'ENOSPC': return 'Auf dem Laufwerk ist nicht genügend Speicherplatz frei.';
    case 'EROFS': return 'Dieses Laufwerk ist schreibgeschützt. Bitte einen anderen Ordner wählen.';
    default: return error?.message || 'Die Datei konnte nicht gespeichert werden.';
  }
}
async function writeAtomically(filename, buffer) {
  const temporary = `${filename}.${crypto.randomUUID()}.tmp`;
  try { await fs.writeFile(temporary, buffer); }
  catch (error) { await fs.rm(temporary, { force: true }).catch(() => {}); throw new Error(fileErrorMessage(error)); }
  for (let attempt = 0; ; attempt++) {
    try { await fs.rename(temporary, filename); return; }
    catch (error) {
      if (['EBUSY', 'EPERM', 'EACCES'].includes(error?.code) && attempt < 3) { await new Promise(resolve => setTimeout(resolve, 150)); continue; }
      await fs.rm(temporary, { force: true }).catch(() => {});
      throw new Error(['EBUSY', 'EPERM', 'EACCES'].includes(error?.code) ? 'Die Datei ist gerade in einem anderen Programm geöffnet. Bitte dort schließen und erneut speichern.' : fileErrorMessage(error));
    }
  }
}
function saveFilter(extension) {
  if (extension === 'pdf') return { name: 'PDF-Dokument', extensions: ['pdf'] };
  if (extension === 'docx') return { name: 'Word-Dokument', extensions: ['docx'] };
  if (extension === 'png' || extension === 'jpg' || extension === 'jpeg') return { name: 'Bild', extensions: [extension] };
  return { name: 'Briefdatei oder Sicherung', extensions: [extension] };
}
const previewDirectory = () => path.join(app.getPath('temp'), 'DIN-Brief-Studio');
function cleanPreviews() {
  try {
    const directory = previewDirectory(), limit = Date.now() - TEMP_MAX_AGE;
    for (const name of fsSync.readdirSync(directory)) {
      try { const filename = path.join(directory, name); if (fsSync.statSync(filename).mtimeMs < limit) fsSync.rmSync(filename, { force: true }); }
      catch { /* Datei ist vermutlich noch geöffnet. */ }
    }
  } catch { /* Ordner fehlt. */ }
}
function external(url) {
  try {
    const parsed = new URL(url);
    const referenceHosts=['www.verbraucherzentrale.de','www.verbraucherzentrale.nrw','www.vzhh.de','www.gesetze-im-internet.de','www.bundesnetzagentur.de','www.tlfdi.de','web.arbeitsagentur.de','www.sparkasse.de','www.justiz.sachsen.de','ejustice.hessen.de'];
    if (parsed.protocol === 'mailto:' || (parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port && (parsed.hostname === 'wa.me' || referenceHosts.includes(parsed.hostname)))) return shell.openExternal(url).then(() => true);
  } catch { /* Unbekannte Protokolle bleiben gesperrt. */ }
  return Promise.resolve(false);
}
async function editHistory(action) {
  if (!window) return;
  const handled = await window.webContents.executeJavaScript(action === 'undo' ? 'globalThis.studioTextUndo?.()' : 'globalThis.studioTextRedo?.()');
  if (!handled) window.webContents[action]();
}
// Führt Code im Fenster aus, bricht aber ab, wenn das Fenster hängt oder abstürzt.
function guardedScript(win, script, timeout) {
  return new Promise((resolve, reject) => {
    let timer = null;
    const fail = () => { cleanup(); reject(new Error('Das Programmfenster reagiert nicht.')); };
    const cleanup = () => { clearTimeout(timer); win.off('unresponsive', fail); win.webContents.off('render-process-gone', fail); };
    if (timeout) timer = setTimeout(fail, timeout);
    win.on('unresponsive', fail);
    win.webContents.on('render-process-gone', fail);
    win.webContents.executeJavaScript(script).then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });
}
function createWindow() {
  window = new BrowserWindow({ width: 1440, height: 980, minWidth: 960, minHeight: 700, show: false, title: 'DIN-Brief Studio', backgroundColor: '#f0f2f7', icon: path.join(root, 'app-icon-512.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  window.webContents.setWindowOpenHandler(({ url }) => { void external(url).catch(() => {}); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (url !== `${origin}/index.html`) { event.preventDefault(); void external(url).catch(() => {}); } });
  window.webContents.on('did-start-loading', () => { rendererReady = false; });
  window.webContents.on('context-menu', (_event, params) => {
    const items = params.isEditable ? [
      {label:'Rückgängig',click:()=>{void editHistory('undo');}},{label:'Wiederholen',click:()=>{void editHistory('redo');}},{type:'separator'},
      {role:'cut',label:'Ausschneiden'},{role:'copy',label:'Kopieren'},{role:'paste',label:'Einfügen'},{role:'selectAll',label:'Alles auswählen'},
      {type:'separator'},{label:'Rechtschreibung prüfen',click:()=>{void window.webContents.executeJavaScript("document.querySelector('[data-step=letter]').click(); document.getElementById('checkSpelling').click();");}},
    ] : [{role:'copy',label:'Kopieren',enabled:Boolean(params.selectionText)}];
    Menu.buildFromTemplate(items).popup({window});
  });
  window.once('ready-to-show', () => {
    if (!process.env.DIN_BRIEF_TEST_PROFILE) window.show();
    const recovered = storage?.recoveredFrom;
    if (recovered) {
      void dialog.showMessageBox(window, {
        type: 'warning', title: 'Arbeitsbereich wiederhergestellt', buttons: ['OK', 'Ordner öffnen'], defaultId: 0, cancelId: 0,
        message: recovered.backup ? 'Der gespeicherte Arbeitsbereich war beschädigt und wurde aus der letzten Sicherung wiederhergestellt.' : 'Der gespeicherte Arbeitsbereich war beschädigt. Es wurde ein leerer Arbeitsbereich angelegt.',
        detail: (recovered.backup ? `Verwendete Sicherung: ${recovered.backup}\nÄnderungen nach dieser Sicherung fehlen möglicherweise. Bitte prüfe deine Briefe.\n\n` : 'Es wurde keine lesbare Sicherung gefunden. Falls du eine exportierte Sicherung hast, kannst du sie über „Briefdatei oder Sicherung öffnen“ einlesen.\n\n') + `Die beschädigte Datei wurde als „${recovered.brokenFile}“ im Programmordner aufbewahrt.`,
      }).then(result => { if (result.response === 1) void shell.openPath(app.getPath('userData')); });
    }
  });
  window.webContents.on('render-process-gone', async (_event, details) => {
    if (details.reason === 'clean-exit' || allowClose || closing) return;
    const result = await dialog.showMessageBox(window, { type: 'error', title: 'Fenster abgestürzt', message: 'Das Programmfenster wurde unerwartet beendet.', detail: 'Zuletzt gespeicherte Änderungen bleiben erhalten. Du kannst das Fenster neu laden oder das Programm beenden.', buttons: ['Neu laden', 'Beenden'], defaultId: 0, cancelId: 1 });
    if (window.isDestroyed()) return;
    if (result.response === 0) window.webContents.reload();
    else { allowClose = true; app.quit(); }
  });
  window.on('close', async event => {
    if (allowClose || window.webContents.isCrashed()) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    try {
      // Die Rückfrage kann auf eine Antwort warten; abgebrochen wird nur, wenn das Fenster hängt.
      const mayClose=await guardedScript(window, 'globalThis.studioBeforeClose?.() ?? true', 0);
      if(!mayClose){closing=false;return;}
      await guardedScript(window, 'globalThis.studioFlush?.()', CLOSE_TIMEOUT); allowClose = true;
    }
    catch (error) {
      const hung = /reagiert nicht/.test(error?.message || '');
      const result = await dialog.showMessageBox(window, { type: 'error', title: 'Speichern nicht abgeschlossen', message: hung ? 'Das Programmfenster reagiert nicht. Der Arbeitsbereich konnte nicht gespeichert werden.' : 'Der Arbeitsbereich konnte nicht gespeichert werden.', detail: hung ? 'Du kannst noch etwas warten und es erneut versuchen. Bereits lokal gespeicherte Änderungen bleiben erhalten.' : 'Du kannst zurückkehren und eine vollständige Sicherung exportieren.', buttons: ['Zurück', 'Trotzdem schließen'], defaultId: 0, cancelId: 0 });
      allowClose = result.response === 1;
    }
    closing = false;
    if (allowClose) window.close();
  });
  void window.loadURL(`${origin}/index.html`);
}

async function manualUpdateCheck() {
  if (!updates || updates.current().status === 'disabled') {
    await dialog.showMessageBox(window, { type: 'info', title: 'Updates', message: 'Updates gibt es nur in der installierten App.', buttons: ['OK'] });
    return;
  }
  const result = await updates.check();
  const messages = {
    current: `Du verwendest die aktuelle Version ${app.getVersion()}.`,
    downloading: `Version ${result.version || ''} wird heruntergeladen und beim Beenden installiert.`.replace('  ', ' '),
    ready: `Version ${result.version || ''} ist bereit und wird beim Beenden installiert.`.replace('  ', ' '),
    error: 'Die Suche nach Updates war nicht möglich. Bitte die Internetverbindung prüfen und später erneut versuchen.',
  };
  await dialog.showMessageBox(window, { type: result.status === 'error' ? 'warning' : 'info', title: 'Updates', message: messages[result.status] || 'Die Suche nach Updates läuft.', buttons: ['OK'] });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    if (window?.isMinimized()) window.restore(); window?.show(); window?.focus();
    const filename = openPathFrom(argv, workingDirectory);
    if (filename) void deliverOpenFile(filename);
  });
  app.whenReady().then(() => {
    // Nur in der installierten App und nie in Testprofilen.
    updates = createUpdates({ app, getWindow: () => window, enabled: app.isPackaged && !process.env.DIN_BRIEF_TEST_PROFILE });
    handle('studio:update-status', () => updates.current());
    storage = createStorage(app.getPath('userData'));
    cleanPreviews();
    const accountSession=createSessionStorage(app.getPath('userData'),safeStorage);
    handle('studio:load-session',()=>accountSession.load());
    handle('studio:save-session',value=>accountSession.save(value));
    handle('studio:cloud-test-config',()=>testCloud);
    protocol.handle('studio', async request => {
      try {
        const url = new URL(request.url);
        if (url.host !== 'app' || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 403 });
        const filename = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
        const relative = path.relative(root, filename);
        if (relative.startsWith('..') || path.isAbsolute(relative)) return new Response(null, { status: 403 });
        const response = await net.fetch(pathToFileURL(filename).href);
        const headers = new Headers(response.headers);
        headers.set('Content-Security-Policy', csp);
        return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
      } catch { return new Response('Datei nicht gefunden', { status: 404 }); }
    });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    handle('studio:load-storage', () => storage.read());
    handle('studio:save-storage', value => { storage.save(value); return true; });
    handle('studio:read-asset', ({scope,id}) => storage.readAsset(scope,id));
    handle('studio:write-asset', ({scope,id,bytes}) => storage.writeAsset(scope,id,bytes));
    handle('studio:prune-assets', ({scope,keep}) => {storage.pruneAssets(scope,keep);return true;});
    handle('studio:save-file', async ({ filename, bytes }) => {
      if (typeof filename !== 'string' || filename.length > 240 || /[\\/:\x00-\x1f]/.test(filename) || !/\.(pdf|docx|json|dinbrief|png|jpe?g)$/i.test(filename)) throw new Error('Ungültiger Dateiname.');
      const buffer = bytesOf(bytes);
      const result = await dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('documents'), filename), filters: [saveFilter(path.extname(filename).slice(1).toLowerCase())] });
      if (result.canceled || !result.filePath) return false;
      await writeAtomically(result.filePath, buffer);
      return true;
    });
    handle('studio:open-file', async () => {
      const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Briefdatei oder Sicherung', extensions: ['dinbrief', 'json'] }] });
      if (result.canceled || !result.filePaths[0]) return null;
      return readLetterFile(result.filePaths[0]);
    });
    handle('studio:pending-open-file', async () => {
      rendererReady = true;
      const filename = pendingOpenPath;
      pendingOpenPath = null;
      return filename ? readLetterFile(filename) : null;
    });
    handle('studio:preview-pdf', async value => {
      const bytes = bytesOf(value);
      if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('Ungültige PDF-Datei.');
      const directory = previewDirectory();
      await fs.mkdir(directory, { recursive: true });
      const filename = path.join(directory, `Briefvorschau-${crypto.randomUUID()}.pdf`);
      await fs.writeFile(filename, bytes);
      const error = await shell.openPath(filename);
      if (error) throw new Error('Kein PDF-Programm zum Öffnen verfügbar. Bitte die PDF-Datei speichern.');
      return true;
    });
    handle('studio:copy', text => { if (typeof text !== 'string' || text.length > 500000) throw new Error('Ungültiger Text.'); clipboard.writeText(text); return true; });
    handle('studio:open-external', async url => {
      if (typeof url !== 'string' || url.length > 2 * 1024 * 1024 || !(await external(url))) throw new Error('Dieser Link kann nicht geöffnet werden.');
      return true;
    });
    // Menübefehle laufen über die Oberfläche, damit offene Dialoge nicht übergangen werden.
    const command = id => { void window?.webContents.executeJavaScript(`globalThis.studioMenuCommand?.(${JSON.stringify(id)})`).catch(() => {}); };
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Datei', submenu: [{ label: 'Neuer Brief', accelerator: 'CmdOrCtrl+N', click: () => command('newDocument') }, { label: 'Briefdatei oder Sicherung öffnen …', accelerator: 'CmdOrCtrl+O', click: () => command('nativeOpen') }, { label: 'Briefdatei speichern …', accelerator: 'CmdOrCtrl+S', click: () => command('saveProject') }, { type: 'separator' }, { label: 'Drucken …', accelerator: 'CmdOrCtrl+P', click: () => command('printLetter') }, { type: 'separator' }, { role: 'quit', label: 'Beenden' }] },
      { label: 'Bearbeiten', submenu: [{ label: 'Rückgängig', accelerator:'CmdOrCtrl+Z', click:()=>{void editHistory('undo');} }, { label: 'Wiederholen', accelerator:'CmdOrCtrl+Y', click:()=>{void editHistory('redo');} }, { type: 'separator' }, { role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' }] },
      { label: 'Ansicht', submenu: [{ role: 'resetZoom', label: 'Originalgröße' }, { role: 'zoomIn', label: 'Vergrößern' }, { role: 'zoomOut', label: 'Verkleinern' }, { role: 'togglefullscreen', label: 'Vollbild' }] },
      { label: 'Hilfe', submenu: [{ label: 'Nach Updates suchen …', click: () => { void manualUpdateCheck(); } }, { label: 'Über DIN-Brief Studio', click: () => { void dialog.showMessageBox(window, { type: 'info', title: 'Über DIN-Brief Studio', message: `DIN-Brief Studio ${app.getVersion()}`, detail: 'Briefe nach DIN 5008 schreiben, ablegen und ausgeben. Updates werden automatisch geladen und beim Beenden installiert.', buttons: ['OK'] }); } }, { type: 'separator' }, { label: 'Lizenzen anzeigen', click: () => { void shell.openPath(app.isPackaged ? path.join(process.resourcesPath, 'Lizenzen') : path.join(root, 'vendor/licenses')); } }] },
    ]));
    createWindow();
    updates.start();
  }).catch(error => { dialog.showErrorBox('DIN-Brief Studio konnte nicht starten', error.message); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { storage?.close(); cleanPreviews(); });
}
