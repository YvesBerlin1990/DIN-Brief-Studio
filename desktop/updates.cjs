// Automatische Updates über das öffentliche Release-Repository (siehe package.json → build.publish).
// Vollautomatisch: Beim Start und danach alle 6 Stunden prüfen, im Hintergrund herunterladen
// und beim Beenden still installieren. Ohne Internet oder bei Fehlern läuft die App normal weiter.
const SIX_HOURS = 6 * 60 * 60 * 1000;

function createUpdates({ app, getWindow, enabled, loadUpdater = () => require('electron-updater').autoUpdater }) {
  let updater = null;
  let state = { status: enabled ? 'idle' : 'disabled', version: null };
  const notify = () => { const win = getWindow(); if (win && !win.isDestroyed()) win.webContents.send('studio:update-status', state); };
  const set = next => { state = { ...state, ...next }; notify(); };

  function load() {
    if (updater || !enabled) return updater;
    updater = loadUpdater();
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.logger = null;
    updater.on('checking-for-update', () => set({ status: 'checking' }));
    updater.on('update-not-available', () => set({ status: 'current' }));
    updater.on('update-available', info => set({ status: 'downloading', version: info?.version || null }));
    updater.on('update-downloaded', info => set({ status: 'ready', version: info?.version || state.version }));
    updater.on('error', () => set({ status: 'error' }));
    return updater;
  }

  async function check() {
    if (!load()) return state;
    try { await updater.checkForUpdates(); } catch { set({ status: 'error' }); }
    return state;
  }

  function start() {
    if (!enabled) return;
    setTimeout(() => { void check(); }, 10_000).unref?.();
    setInterval(() => { if (state.status !== 'ready' && state.status !== 'downloading') void check(); }, SIX_HOURS).unref?.();
  }

  return { start, check, current: () => state, version: () => app.getVersion() };
}

module.exports = { createUpdates };
