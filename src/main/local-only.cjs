// Die Briefoberfläche verwendet ausschließlich lokale Ressourcen. Programmupdates
// behalten ihre eigene electron-updater-Sitzung und werden hier nicht verändert.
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

module.exports = { isLocalRequest, installLocalOnlyPolicy };
