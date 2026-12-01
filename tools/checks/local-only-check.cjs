const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const { inspectAppArchive } = require('../release/inspect-app-archive.cjs');

async function verifyLocalOnly(app, page, packaged) {
  const methods = await page.evaluate(() => ['loadSession', 'saveSession', 'cloudTestConfig'].map(name => typeof desktopBridge[name]));
  assert.deepEqual(methods, ['undefined', 'undefined', 'undefined']);
  let requests = 0;
  const server = http.createServer((_request, response) => { requests++; response.end('Fiktive Update-Pruefung'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const result = await app.evaluate(async ({ app, session }, url) => {
      let blocked = false;
      try { await session.defaultSession.fetch(url); } catch { blocked = true; }
      const requireApp = process.getBuiltinModule('module').createRequire(process.getBuiltinModule('path').join(app.getAppPath(), 'package.json'));
      const { getNetSession } = requireApp('electron-updater/out/electronHttpExecutor');
      const updater = getNetSession();
      return { blocked, separate: updater !== session.defaultSession, text: await (await updater.fetch(url)).text() };
    }, url);
    assert.deepEqual(result, { blocked: true, separate: true, text: 'Fiktive Update-Pruefung' });
    assert.equal(requests, 1, 'Nur die getrennte Update-Sitzung darf den lokalen Prüfserver erreichen.');
  } finally { await new Promise(resolve => server.close(resolve)); }
  if (packaged) {
    const appPath = await app.evaluate(({ app }) => app.getAppPath());
    const pkg = JSON.parse(await fs.readFile(path.join(__dirname, '../../package.json'), 'utf8'));
    inspectAppArchive(appPath, pkg.version);
  }
  return { netzsperre: 'bestanden', updatesitzung: 'getrennt', anmeldeschnittstellen: 'nicht vorhanden' };
}

module.exports = { verifyLocalOnly };
