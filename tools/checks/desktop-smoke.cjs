const {startBlank,leaveLibrary,clickDocumentAction,openLibraryBackup}=require('./navigation-test-helpers.cjs');
const { _electron } = require('playwright-core');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const { sample } = require('./feature-audit.cjs');
const { verifyLocalOnly } = require('./local-only-check.cjs');
const { verifyAccountMigration } = require('./account-migration-smoke.cjs');
const project = path.resolve(__dirname, '../..');

async function main() {
  const scratch = path.join(project, 'tmp');
  await fs.mkdir(scratch, { recursive: true });
  const profile = await fs.mkdtemp(path.join(scratch, 'windows-test-'));
  const packaged = process.argv.includes('--packaged');
  const executablePath = packaged ? path.join(project, 'release/win-unpacked/DIN-Brief Studio.exe') : path.join(project, 'node_modules/electron/dist/electron.exe');
  const options = { executablePath, args: packaged ? [] : [project], env: { ...process.env, DIN_BRIEF_TEST_PROFILE: profile }, timeout: 30000 };
  let electron = await _electron.launch(options);
  let errors = [];
  try {
    let page = await electron.firstWindow();
    page.on('pageerror', e => errors.push(e.message));
    await page.locator('#libraryPage').waitFor();
    console.log(JSON.stringify(await verifyLocalOnly(electron, page, packaged)));
    await startBlank(page);
    const legacyFile = path.join(profile, 'alter-brief.dinbrief.json');
    await fs.writeFile(legacyFile, JSON.stringify({ schemaVersion: 1, app: 'DIN-Brief Studio', letter: sample }));
    await electron.evaluate(({ dialog, Menu, app }, { legacyFile, profile }) => {
      app.setPath('temp', profile);
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [legacyFile] });
      Menu.getApplicationMenu().items[0].submenu.items.find(item => item.label.startsWith('Briefdatei oder Sicherung')).click();
    }, { legacyFile, profile });
    await page.waitForFunction(subject => document.getElementById('subject').value === subject, sample.subject);
    for (const [field, value] of Object.entries(sample)) {
      if (['showMarks','showPunch'].includes(field)) assert.equal(await page.locator('#' + field).isChecked(), value);
      else assert.equal(await page.locator('#' + field).inputValue(), value);
    }
    assert.equal(await page.locator('#recipientPlausibility').evaluate(el => getComputedStyle(el).fontSize), '16px');
    assert.equal(await page.locator('#recipientPlausibility').evaluate(el => el.closest('#letterPage')), null);
    await page.locator('#recipient').fill('Nordlicht Mobilfunk GmbH\nKundenservice\nHafenstraße 12\n20457 Hamburg');
    await page.locator('#addressSenderTab').click();await page.locator('#senderWindowOptions').evaluate(el=>{el.open=true;});
    await page.locator('#senderWindowLine').fill('Mara Weber · Brunnenstraße 18 · 10119 Berlin');
    await page.locator('#senderStreet').fill('Brunnenstraße 18');
    await page.locator('#senderCity').fill('10119 Berlin');
    await page.locator('[data-step="letter"]').click();
    await page.locator('#previewSubject').fill('Kündigung meines Mobilfunkvertrags');
    await page.locator('#previewSalutation').fill('Sehr geehrte Damen und Herren,');
    await page.locator('#previewClosing').fill('Mit freundlichen Grüßen');
    await page.locator('#bodyEditorField').fill('hiermit kündige ich meinen Mobilfunkvertrag fristgerecht zum nächstmöglichen Zeitpunkt.\n\nBitte bestätigen Sie mir die Kündigung und das Vertragsende schriftlich.');
    await page.locator('#previewSignature').fill('Mara Weber');
    await page.locator('#documentTitle').fill('Mein Windows-Testbrief');
    await page.evaluate(() => globalThis.studioFlush());
    assert.match(JSON.stringify(await page.evaluate(() => desktopBridge.loadStorage())), /Mein Windows-Testbrief/);
    assert.equal(await page.locator('#bodyText').evaluate(el => getComputedStyle(el).fontSize), '16px');
    await page.locator('#previewZoom').selectOption('1');
    await page.waitForFunction(() => document.getElementById('letterPage').style.zoom === '1');
    await page.locator('#previewZoom').selectOption('0.85');
    const setSavePath = filename => electron.evaluate(({ dialog }, filename) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: filename }); }, path.join(profile, filename));
    await setSavePath('brief.pdf'); await page.locator('[data-step="export"]').click(); await page.locator('#savePdf').click();
    await page.waitForFunction(() => document.getElementById('status').textContent === 'PDF-Datei gespeichert');
    const pdf = await fs.readFile(path.join(profile, 'brief.pdf')); assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
    assert.equal((await PDFDocument.load(pdf)).getTitle(), 'Kündigung meines Mobilfunkvertrags');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.document-toolbar').evaluate(el => getComputedStyle(el).display), 'none');
    assert.equal(await page.locator('.preview-tools').evaluate(el => getComputedStyle(el).display), 'none');
    await page.emulateMedia({ media: 'screen' });
    await page.locator('[data-step="export"]').click();
    await setSavePath('brief.docx'); await page.locator('#saveWord').click();
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Word-Datei gespeichert');
    const docx = await fs.readFile(path.join(profile, 'brief.docx')); assert.equal(docx.subarray(0,2).toString(), 'PK');
    await page.locator('#openLibrary').click();
    await clickDocumentAction(page.locator('[data-document-action="copy"]').first());
    assert.equal(await page.locator('.document-row').count(), 2);
    await openLibraryBackup(page);await setSavePath('sicherung.json'); await page.locator('#exportWorkspace').click();
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Vollständige Sicherung gespeichert');
    const backup = JSON.parse(await fs.readFile(path.join(profile, 'sicherung.json'), 'utf8'));
    assert.equal(backup.kind, 'din-brief-workspace'); assert.equal(backup.documents.length, 3);
    await page.locator('#importWorkspace').setInputFiles(path.join(profile,'sicherung.json'));
    await page.locator('#confirmAccept').click();
    await page.waitForFunction(() => document.querySelectorAll('.document-row').length === 4);
    await leaveLibrary(page);
    await electron.evaluate(({ shell, BrowserWindow }) => {
      globalThis.auditNative = { external: [], previews: [] };
      shell.openExternal = async url => { globalThis.auditNative.external.push(url); };
      shell.openPath = async filename => { globalThis.auditNative.previews.push(filename); return ''; };
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      contents.on('will-navigate', event => event.preventDefault());
      contents.print = (settings, callback) => { globalThis.auditNative.print = settings; callback(true); };
    });
    await page.locator('[data-step="export"]').click();
    await page.locator('.share-options').evaluate(el => { el.open = true; });
    await page.locator('#copyText').click();
    const copied = await electron.evaluate(({ clipboard }) => clipboard.readText());
    assert.match(copied, /Kündigung meines Mobilfunkvertrags/);
    assert.match(copied, /KD-42/);
    await page.locator('#shareEmail').click({ noWaitAfter: true });
    await page.locator('#shareWhatsapp').click({ noWaitAfter: true });
    await page.locator('#openPreview').click();
    await page.waitForFunction(() => document.getElementById('status').textContent === 'PDF-Vorschau geöffnet');
    // Drucken öffnet inzwischen die fertige PDF im PDF-Programm (Drucker und Seiten wählt man dort).
    await page.locator('#printLetter').click();
    await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Fertige PDF geöffnet'));
    const native = await electron.evaluate(() => globalThis.auditNative);
    assert.equal(native.external.length, 2);
    assert.ok(native.external.some(url => url.startsWith('mailto:') && decodeURIComponent(url).includes('KD-42')));
    assert.ok(native.external.some(url => url.startsWith('https://wa.me/') && decodeURIComponent(url).includes('KD-42')));
    assert.equal(native.previews.length, 2);
    for (const preview of native.previews) assert.equal((await fs.readFile(preview)).subarray(0,5).toString(), '%PDF-');
    await page.locator('[data-step="addresses"]').click();
    // Visual layout is captured in the browser audit; the hidden Windows test
    // exercises native functions without requiring the window to be shown.
    const printBytes = await electron.evaluate(async ({BrowserWindow}) => (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:false,preferCSSPageSize:true})).length);
    assert.ok(printBytes > 10000);
    await page.evaluate(() => globalThis.studioFlush());
    await electron.close();
    electron = await _electron.launch(options);
    page = await electron.firstWindow();
    await page.waitForFunction(() => document.getElementById('documentTitle').value === 'Mein Windows-Testbrief');
    await page.locator('#openLibrary').click();
    assert.equal(await page.locator('.document-row').count(), 4);
    assert.equal(await page.evaluate(() => typeof globalThis.require), 'undefined');
    const rejected = await page.evaluate(async () => { try { await desktopBridge.saveFile('../outside.json', new Uint8Array([1])); return false; } catch { return true; } });
    assert.equal(rejected, true);
    for (const url of ['file:///C:/Windows/notepad.exe', 'javascript:alert(1)', 'https://example.invalid']) {
      assert.equal(await page.evaluate(async url => { try { await desktopBridge.openExternal(url); return false; } catch { return true; } }, url), true);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ packaged, pdfBytes: pdf.length, docxBytes: docx.length, printBytes, restoredDocuments: 4, restart: 'passed', legacyImport: 'passed', clipboard: 'passed', preview: 'passed', print: 'passed', emailLink: 'passed', whatsappLink: 'passed', fontSize: '16px', errors }));
  } finally { await electron.close(); }
  console.log(JSON.stringify(await verifyAccountMigration(options)));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
