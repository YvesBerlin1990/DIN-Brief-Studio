import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";

const require = createRequire(import.meta.url);
const { createUpdates } = require("../src/main/updates.cjs");
const app = { getVersion: () => "0.11.0" };

function fakeWindow(sent) {
  return { isDestroyed: () => false, webContents: { send: (channel, value) => sent.push([channel, value]) } };
}

test("Updates sind außerhalb der installierten App abgeschaltet", async () => {
  let loaded = false;
  const updates = createUpdates({ app, getWindow: () => null, enabled: false, loadUpdater: () => { loaded = true; } });
  updates.start();
  assert.equal((await updates.check()).status, "disabled");
  assert.equal(loaded, false);
});

test("Updates laden vollautomatisch und installieren beim Beenden", async () => {
  const sent = [];
  const updater = Object.assign(new EventEmitter(), {
    async checkForUpdates() { this.emit("checking-for-update"); this.emit("update-available", { version: "0.12.0" }); this.emit("update-downloaded", { version: "0.12.0" }); },
  });
  const updates = createUpdates({ app, getWindow: () => fakeWindow(sent), enabled: true, loadUpdater: () => updater });
  const result = await updates.check();
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(updater.allowPrerelease, false);
  assert.equal(updater.allowDowngrade, false);
  assert.deepEqual(result, { status: "ready", version: "0.12.0" });
  assert.deepEqual(sent.map(([channel, value]) => [channel, value.status]), [
    ["studio:update-status", "checking"], ["studio:update-status", "downloading"], ["studio:update-status", "ready"],
  ]);
});

test("Fehler beim Suchen (z. B. offline) lassen die App weiterlaufen", async () => {
  const updater = Object.assign(new EventEmitter(), { async checkForUpdates() { throw new Error("offline"); } });
  const updates = createUpdates({ app, getWindow: () => null, enabled: true, loadUpdater: () => updater });
  assert.equal((await updates.check()).status, "error");
});

test("Updates kommen aus dem öffentlichen App-Repository, lokale Builds veröffentlichen nie", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(pkg.build.publish, [{ provider: "github", owner: "YvesBerlin1990", repo: "DIN-Brief-Studio", releaseType: "release" }]);
  assert.ok(pkg.dependencies["electron-updater"]);
  assert.equal(pkg.build.afterPack, "tools/build/prepare-update-config.cjs");
  assert.match(pkg.scripts["desktop:pack"], /--publish never/);
  assert.match(pkg.scripts["desktop:dist"], /--publish never/);
  const main = await readFile(new URL("../src/main/main.cjs", import.meta.url), "utf8");
  assert.match(main, /enabled: app\.isPackaged && !process\.env\.DIN_BRIEF_TEST_PROFILE/);
});

test("Auch der Verzeichnis-Build enthält eine lesbare Update-Konfiguration ohne Zugangsschlüssel", async () => {
  const prepare = require("../tools/build/prepare-update-config.cjs");
  const yaml = require("js-yaml");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const directory = await mkdtemp(join(tmpdir(), "din-brief-update-test-"));
  try {
    await prepare({
      electronPlatformName: "win32", appOutDir: directory, targets: [],
      packager: {
        config: { publish: [{ ...pkg.build.publish[0], token: "NICHT-IN-DIE-APP-UEBERNEHMEN" }] },
        appInfo: { updaterCacheDirName: "din-brief-studio-updater" },
        getResourcesDir: output => join(output, "resources"),
      },
    });
    const config = yaml.load(await readFile(join(directory, "resources/app-update.yml"), "utf8"));
    assert.deepEqual(config, {
      provider: "github", owner: "YvesBerlin1990", repo: "DIN-Brief-Studio",
      updaterCacheDirName: "din-brief-studio-updater",
    });
  } finally { await rm(directory, { recursive: true, force: true }); }
});
