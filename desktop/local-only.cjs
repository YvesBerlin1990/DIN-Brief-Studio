// Die Briefoberfläche darf ausschließlich lokale Ressourcen verwenden.
// Programmupdates benutzen die getrennte electron-updater-Sitzung.
const LEGACY_ASSETS = Object.freeze([
  'auth-client.js', 'auth-ui.js', 'cloud-auth.js', 'cloud-config.js',
  'cloud-transport.js', 'sync-manager.js', 'sync-data.js',
  'account-ui.js', 'account-sync.css',
]);

function isLocalRequest(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'studio:') return url.hostname === 'app' && !url.username && !url.password && !url.port;
    return ['file:', 'data:', 'blob:', 'devtools:'].includes(url.protocol);
  } catch { return false; }
}

function installLocalOnlyPolicy(targetSession) {
  targetSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    callback({ cancel: !isLocalRequest(details.url) });
  });
}

module.exports = { LEGACY_ASSETS, isLocalRequest, installLocalOnlyPolicy };
