const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, clipboard, session, safeStorage } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createStorage } = require('./storage.cjs');
const { createSessionStorage } = require('./secure-session.cjs');
const testCloud = process.env.DIN_BRIEF_TEST_PROFILE && process.env.DIN_BRIEF_TEST_EMULATORS ? JSON.parse(process.env.DIN_BRIEF_TEST_EMULATORS) : null;
if(testCloud && ['auth','firestore','storage'].some(key=>!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(testCloud[key]||'')))throw new Error('Ungültige Testumgebung.');

const origin = 'studio://app';
const root = path.resolve(__dirname, '../public');
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://firebasestorage.googleapis.com "+(testCloud?Object.values(testCloud).join(' '):'')+"; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
app.setAppUserModelId('de.dinbrief.studio');
protocol.registerSchemesAsPrivileged([{ scheme: 'studio', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setName('DIN-Brief Studio');
app.setPath('userData', process.env.DIN_BRIEF_TEST_PROFILE ? path.resolve(process.env.DIN_BRIEF_TEST_PROFILE) : path.join(app.getPath('appData'), 'DIN-Brief Studio'));
let window;
let storage;
let allowClose = false;
let closing = false;

function trusted(event) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || !event.senderFrame.url.startsWith(`${origin}/`)) throw new Error('Zugriff verweigert.');
}
function handle(channel, callback) {
  ipcMain.handle(channel, async (event, value) => { trusted(event); return callback(value); });
}
function bytesOf(value) {
  if (!(value instanceof Uint8Array) || !value.byteLength || value.byteLength > 128 * 1024 * 1024) throw new Error('Ungültige Datei oder Datei zu groß (maximal 128 MB).');
  return Buffer.from(value);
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
function createWindow() {
  window = new BrowserWindow({ width: 1440, height: 980, minWidth: 960, minHeight: 700, show: false, title: 'DIN-Brief Studio', backgroundColor: '#f0f2f7', icon: path.join(root, 'app-icon-512.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  window.webContents.setWindowOpenHandler(({ url }) => { void external(url).catch(() => {}); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (url !== `${origin}/index.html`) { event.preventDefault(); void external(url).catch(() => {}); } });
  window.webContents.on('context-menu', (_event, params) => {
    const items = params.isEditable ? [
      {label:'Rückgängig',click:()=>{void editHistory('undo');}},{label:'Wiederholen',click:()=>{void editHistory('redo');}},{type:'separator'},
      {role:'cut',label:'Ausschneiden'},{role:'copy',label:'Kopieren'},{role:'paste',label:'Einfügen'},{role:'selectAll',label:'Alles auswählen'},
      {type:'separator'},{label:'Rechtschreibung prüfen',click:()=>{void window.webContents.executeJavaScript("document.querySelector('[data-step=letter]').click(); document.getElementById('checkSpelling').click();");}},
    ] : [{role:'copy',label:'Kopieren',enabled:Boolean(params.selectionText)}];
    Menu.buildFromTemplate(items).popup({window});
  });
  window.once('ready-to-show', () => { if (!process.env.DIN_BRIEF_TEST_PROFILE) window.show(); });
  window.on('close', async event => {
    if (allowClose) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    try {
      const mayClose=await window.webContents.executeJavaScript('globalThis.studioBeforeClose?.() ?? true');
      if(!mayClose){closing=false;return;}
      await window.webContents.executeJavaScript('globalThis.studioFlush?.()'); allowClose = true;
    }
    catch {
      const result = await dialog.showMessageBox(window, { type: 'error', title: 'Speichern nicht abgeschlossen', message: 'Der Arbeitsbereich konnte nicht gespeichert werden.', detail: 'Du kannst zurückkehren und eine vollständige Sicherung exportieren.', buttons: ['Zurück', 'Trotzdem schließen'], defaultId: 0, cancelId: 0 });
      allowClose = result.response === 1;
    }
    closing = false;
    if (allowClose) window.close();
  });
  void window.loadURL(`${origin}/index.html`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.show(); window?.focus(); });
  app.whenReady().then(() => {
    storage = createStorage(app.getPath('userData'));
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
      const result = await dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('documents'), filename), filters: [{ name: 'Briefdatei', extensions: [path.extname(filename).slice(1)] }] });
      if (result.canceled || !result.filePath) return false;
      await fs.writeFile(result.filePath, buffer);
      return true;
    });
    handle('studio:open-file', async () => {
      const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Briefdatei oder Sicherung', extensions: ['json', 'dinbrief'] }] });
      if (result.canceled) return null;
      const filename = result.filePaths[0];
      if ((await fs.stat(filename)).size > 128 * 1024 * 1024) throw new Error('Die Datei ist zu groß (maximal 128 MB).');
      return { name: path.basename(filename), text: await fs.readFile(filename, 'utf8') };
    });
    handle('studio:preview-pdf', async value => {
      const bytes = bytesOf(value);
      if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('Ungültige PDF-Datei.');
      const directory = path.join(app.getPath('temp'), 'DIN-Brief-Studio');
      await fs.mkdir(directory, { recursive: true });
      const filename = path.join(directory, `Briefvorschau-${Date.now()}.pdf`);
      await fs.writeFile(filename, bytes);
      const error = await shell.openPath(filename);
      if (error) throw new Error('Kein PDF-Programm zum Öffnen verfügbar. Bitte die PDF-Datei speichern.');
      return true;
    });
    handle('studio:print', () => new Promise((resolve, reject) => window.webContents.print({ printBackground: false, pageSize: 'A4', margins: { marginType: 'none' } }, (success, reason) => { if (success || reason === 'cancelled') resolve(success); else reject(new Error('Drucken wurde nicht abgeschlossen: ' + reason)); })));
    handle('studio:copy', text => { if (typeof text !== 'string' || text.length > 500000) throw new Error('Ungültiger Text.'); clipboard.writeText(text); return true; });
    handle('studio:open-external', async url => {
      if (typeof url !== 'string' || url.length > 2 * 1024 * 1024 || !(await external(url))) throw new Error('Dieser Link kann nicht geöffnet werden.');
      return true;
    });
    const command = id => { void window?.webContents.executeJavaScript(`document.getElementById(${JSON.stringify(id)})?.click()`); };
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Datei', submenu: [{ label: 'Neuer Brief', accelerator: 'CmdOrCtrl+N', click: () => command('newDocument') }, { label: 'Briefdatei oder Sicherung öffnen …', accelerator: 'CmdOrCtrl+O', click: () => command('nativeOpen') }, { label: 'Briefdatei speichern …', accelerator: 'CmdOrCtrl+S', click: () => command('saveProject') }, { type: 'separator' }, { label: 'Drucken …', accelerator: 'CmdOrCtrl+P', click: () => command('printLetter') }, { type: 'separator' }, { role: 'quit', label: 'Beenden' }] },
      { label: 'Bearbeiten', submenu: [{ label: 'Rückgängig', accelerator:'CmdOrCtrl+Z', click:()=>{void editHistory('undo');} }, { label: 'Wiederholen', accelerator:'CmdOrCtrl+Y', click:()=>{void editHistory('redo');} }, { type: 'separator' }, { role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' }] },
      { label: 'Ansicht', submenu: [{ role: 'resetZoom', label: 'Originalgröße' }, { role: 'zoomIn', label: 'Vergrößern' }, { role: 'zoomOut', label: 'Verkleinern' }, { role: 'togglefullscreen', label: 'Vollbild' }] },
      { label: 'Hilfe', submenu: [{ label: 'Lizenzen anzeigen', click: () => { void shell.openPath(app.isPackaged ? path.join(process.resourcesPath, 'Lizenzen') : path.join(root, 'vendor/licenses')); } }] },
    ]));
    createWindow();
  }).catch(error => { dialog.showErrorBox('DIN-Brief Studio konnte nicht starten', error.message); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => storage?.close());
}
