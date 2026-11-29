const assert = require('node:assert/strict');
const { LEGACY_ASSETS } = require('../../desktop/local-only.cjs');

async function verifyLocalOnly(electron, page, packaged) {
  assert.equal(await page.locator('#authForm, #accountDialog, #syncConflictDialog').count(), 0);
  const bridge = await page.evaluate(() => ({
    loadSession: typeof desktopBridge.loadSession,
    saveSession: typeof desktopBridge.saveSession,
    cloudTestConfig: typeof desktopBridge.cloudTestConfig,
  }));
  assert.deepEqual(Object.values(bridge), ['undefined', 'undefined', 'undefined']);
  const network = await electron.evaluate(async ({ session }) => {
    let result;
    try { await session.defaultSession.fetch('https://example.invalid/local-only-probe'); result = 'allowed'; }
    catch (error) { result = error.message; }
    return { result, separateUpdaterSession: session.fromPartition('electron-updater', { cache: false }) !== session.defaultSession };
  });
  assert.match(network.result, /ERR_BLOCKED_BY_CLIENT/);
  assert.equal(network.separateUpdaterSession, true);
  assert.equal(await page.evaluate(async () => (await fetch('studio://app/cloud-config.js')).status), 403);
  if (packaged) {
    const archive = await electron.evaluate(({ app }) => app.getAppPath());
    const files = require('@electron/asar').listPackage(archive).map(name => name.replaceAll('\\', '/'));
    for (const file of [...LEGACY_ASSETS.map(name => 'public/' + name), 'desktop/secure-session.cjs']) {
      assert.equal(files.some(name => name === '/' + file), false, file + ' darf nicht in der App liegen.');
    }
    assert.ok(files.some(name => name === '/desktop/local-only.cjs'));
    assert.ok(files.some(name => name === '/public/local-migration.js'));
  }
  console.log(JSON.stringify({ localOnly: true, login: 'absent', cloudCodeInInstaller: packaged ? 'absent' : 'not-packaged', externalRequests: 'blocked', updaterSession: 'separate' }));
}

module.exports = { verifyLocalOnly };
