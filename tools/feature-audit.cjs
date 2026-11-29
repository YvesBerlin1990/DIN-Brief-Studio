const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const { startBlank, leaveLibrary } = require('./navigation-test-helpers.cjs');

// Funktionsprüfung der aktuellen Oberfläche: jede Kernfunktion wird einzeln geprüft und im Bericht
// tmp/feature-audit/report.json festgehalten. Der frühere Vergleich mit einem alten Stand (Startdialog,
// Adressbuch, Schreibdialog) entfällt, weil diese Oberflächen bewusst entfernt wurden.
const project = path.resolve(__dirname, '..');
const scratch = path.join(project, 'tmp/feature-audit');
const results = [];
const sample = {
  layoutMode: 'formB', template: 'frei', showMarks: true, showPunch: true,
  senderName: 'Mara Weber', senderWindowLine: 'Mara Weber · Brunnenstraße 18 · 10119 Berlin',
  senderStreet: 'Brunnenstraße 18', senderCity: '10119 Berlin', senderContact: 'mara@example.invalid',
  recipient: 'Beispiel GmbH\nKundenservice\nHafenstraße 12\n20457 Hamburg',
  customerId: 'KD-42', contractId: 'V-77', theirReference: 'AZ-9', ourReference: 'MW-2',
  attachments: 'Vertragskopie\nZahlungsbeleg', place: 'Berlin', date: '2026-11-07',
  subject: 'Bitte um Bearbeitung', salutation: 'Sehr geehrte Damen und Herren,',
  bodyText: 'bitte bearbeiten Sie mein Anliegen.\n\nVielen Dank für Ihre Rückmeldung.', closing: 'Mit freundlichen Grüßen',
};
const fields = Object.keys(sample).filter(key => !['template', 'layoutMode', 'showMarks', 'showPunch'].includes(key));

async function serve(root) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (path.relative(root, filename).startsWith('..')) throw new Error('outside root');
      const body = await fs.readFile(filename);
      response.setHeader('Content-Type', types[path.extname(filename)] || 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');
      response.end(body);
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

async function check(name, callback) {
  try { const detail = await callback(); results.push({ name, passed: true, detail }); }
  catch (error) { results.push({ name, passed: false, error: error.message.split('\n')[0] }); }
}

async function workflow(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async text => { globalThis.auditClipboard = text; } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const step = async key => { if (await page.locator('#libraryPage').isVisible()) await leaveLibrary(page); await page.locator(`[data-step="${key}"]`).click(); };
  const closeDialogs = () => page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(el => el.close()));
  const openDetails = async () => { await closeDialogs(); await step('addresses'); await page.locator('#openBriefDetails').click(); };
  const openPrintOptions = () => page.locator('#printOptions').evaluate(el => { el.open = true; });
  const load = async (letter = sample) => {
    await closeDialogs();
    await page.locator('[data-open-dialog="fileDialog"]').click();
    await page.locator('#loadProject').setInputFiles({ name: 'alter-brief.dinbrief.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, app: 'DIN-Brief Studio', letter })) });
    await page.waitForFunction(letter => document.getElementById('subject').value === letter.subject && document.getElementById('bodyText').value === letter.bodyText, letter, { timeout: 15000 });
    await closeDialogs();
    if (await page.locator('#libraryPage').isVisible()) await leaveLibrary(page);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const values = () => page.evaluate(fields => Object.fromEntries(fields.map(key => [key, document.getElementById(key).value])), fields);
  const download = async button => {
    const pending = page.waitForEvent('download');
    await page.locator(button).click();
    const file = await pending;
    return fs.readFile(await file.path());
  };
  try {
    await page.goto(url);
    await page.locator('#libraryPage').waitFor();
    await check('Start auf „Meine Briefe“ ohne Startdialog und ohne Adressbuch', async () => {
      assert.equal(await page.locator('dialog[open]').count(), 0);
      assert.equal(await page.locator('#openAddressBook').count(), 0);
      assert.equal(await page.locator('[data-open-dialog="addressDialog"]').count(), 0);
      await startBlank(page);
      assert.equal(await page.locator('#stepAddresses').isVisible(), true);
    });
    await check('Alte Briefdatei mit allen Feldern laden', async () => {
      await load();
      assert.deepEqual(await values(), Object.fromEntries(fields.map(key => [key, sample[key]])));
    });
    await check('Direkt auf dem Brief bearbeiten und Formular abgleichen', async () => {
      await step('letter');
      // Die Empfängeranschrift wird inzwischen ausschließlich im Adressbereich bearbeitet.
      for (const [id, field] of [['previewSubject','subject'], ['bodyEditorField','bodyText'], ['previewSalutation','salutation'], ['previewClosing','closing'], ['previewSignature','senderName']]) {
        const text = `Geänderter ${field}`;
        await page.locator('#' + id).click();
        await page.locator('#' + id).press('Control+a');
        await page.keyboard.insertText(text);
        await page.locator('#' + id).blur();
        await page.waitForFunction(([field, text]) => document.getElementById(field).value === text, [field, text]);
      }
    });
    await check('Datum, Vertragsdaten und Anlagen speichern oder verwerfen', async () => {
      await load(); await openDetails();
      await page.locator('#customerId').fill('VERWERFEN');
      await page.locator('#cancelDetails').click();
      assert.equal(await page.locator('#customerId').inputValue(), sample.customerId);
      await openDetails();
      await page.locator('#customerId').fill('KD-NEU');
      await page.locator('#attachments').fill('Neue Anlage');
      await page.locator('#saveDetails').click();
      assert.match(await page.locator('#previewInfoBlock').textContent(), /KD-NEU/);
      assert.match(await page.locator('#previewAttachments').textContent(), /Neue Anlage/);
    });
    await check('Eingabehilfe für Empfängeradressen übernimmt geprüfte Adresse', async () => {
      await load(); await step('addresses'); await page.locator('#addressRecipientTab').click();
      await page.locator('#openAddressBuilder').click();
      assert.equal(await page.locator('#addressBuilderName').inputValue(), 'Beispiel GmbH');
      await page.locator('#addressBuilderPostal').fill('53225'); await page.locator('#addressBuilderCity').fill('Bonn');
      await page.locator('#applyBuiltAddress').click();
      assert.equal(await page.locator('#recipient').inputValue(), sample.recipient.replace('20457 Hamburg', '53225 Bonn'));
      await page.locator('#undoMajorChange').click();
      assert.equal(await page.locator('#recipient').inputValue(), sample.recipient);
    });
    await check('Briefvorlagen ansehen, übernehmen und rückgängig machen', async () => {
      await load(); await page.locator('#openTemplates').click();
      const keys = await page.locator('[data-template-card]').evaluateAll(els => els.map(el => el.dataset.templateCard));
      assert.ok(keys.length >= 17, `nur ${keys.length} Vorlagen`);
      for (const key of keys) {
        await page.locator(`[data-template-card="${key}"]`).click();
        assert.ok(await page.locator('#templatePreviewBody').innerText(), key);
      }
      assert.equal(await page.locator('#subject').inputValue(), sample.subject);
      await page.locator('[data-template-card="kuendigung"]').click();
      await page.locator('#replaceFromTemplate').click(); await page.locator('#confirmAccept').click();
      await page.locator('#writingTools').waitFor();
      assert.notEqual(await page.locator('#subject').inputValue(), sample.subject);
      assert.ok(await page.locator('#bodyText').inputValue());
      await page.locator('#undoMajorChange').click();
      assert.equal(await page.locator('#subject').inputValue(), sample.subject);
      return { templates: keys.length };
    });
    await check('Textabstände ändern, zurücksetzen und automatisch verteilen', async () => {
      // Wie im Alltag: Brieftext im Editor schreiben, dann den freien Platz verteilen.
      await load(); await step('letter');
      await page.locator('#bodyEditorField').fill('Bitte bearbeiten Sie mein Anliegen.');
      if (!await page.locator('.spacing-editor').isVisible()) await page.locator('#toggleInspector').click();
      await page.locator('.spacing-editor').evaluate(el => { el.open = true; });
      for (const key of ['dateSubject','subjectSalutation','salutationBody','bodyClosing','closingSignature']) {
        const output = page.locator(`[data-spacing-output="${key}"]`);
        const before = await output.textContent();
        await page.locator(`[data-spacing-key="${key}"][data-spacing-delta="1"]`).click();
        assert.notEqual(await output.textContent(), before);
        await page.locator(`[data-spacing-key="${key}"][data-spacing-delta="-1"]`).click();
        assert.equal(await output.textContent(), before);
      }
      await page.locator('#resetSpacing').click();
      const standard = await page.locator('[data-spacing-output]').allTextContents();
      await page.locator('#distributeSpacing').click();
      await page.waitForFunction(() => document.getElementById('status').textContent === 'Abstände automatisch verteilt', null, { timeout: 2000 }).catch(async () => { throw new Error('Status: ' + await page.locator('#status').textContent()); });
      assert.notDeepEqual(await page.locator('[data-spacing-output]').allTextContents(), standard);
      await page.locator('#resetSpacing').click();
      if (await page.locator('#letterForm').isVisible()) await page.locator('#toggleInspector').click();
    });
    await check('Form A/B und unabhängige Falt- und Lochmarken', async () => {
      await load(); await step('export'); await openPrintOptions();
      for (const mode of ['formA', 'formB']) {
        await page.locator(`[data-layout-choice="${mode}"]`).click();
        assert.equal(await page.locator('#layoutMode').inputValue(), mode);
        assert.match(await page.locator('#letterPage').getAttribute('class'), mode === 'formA' ? /form-a/ : /form-b/);
      }
      await page.locator('label:has(#showMarks)').click();
      await page.waitForFunction(() => !document.getElementById('letterPage').classList.contains('marks-on'));
      await page.locator('label:has(#showPunch)').click();
      await page.waitForFunction(() => !document.getElementById('letterPage').classList.contains('punch-on'));
      await page.locator('label:has(#showMarks)').click(); await page.locator('label:has(#showPunch)').click();
      await page.waitForFunction(() => ['marks-on', 'punch-on'].every(name => document.getElementById('letterPage').classList.contains(name)));
    });
    for (const width of [1100, 960, 768, 390]) await check(`Druckmarken bei ${width} Pixel Fensterbreite erreichbar`, async () => {
      await closeDialogs(); await page.setViewportSize({ width, height: 1000 });
      await step('export'); await openPrintOptions();
      assert.equal(await page.locator('#showMarks').isVisible(), true);
      assert.equal(await page.locator('#showPunch').isVisible(), true);
      const before = await page.locator('#showMarks').isChecked();
      await page.locator('label:has(#showMarks)').click();
      assert.equal(await page.locator('#showMarks').isChecked(), !before);
      await page.locator('label:has(#showMarks)').click();
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await check('Schreibhilfe mit Pflichtprüfung, Bezügen, Anlagen und Übergabe', async () => {
      await closeDialogs(); await page.locator('#openLibrary').click(); await page.locator('#startAssistant').click();
      await page.locator('#assistantTemplate').selectOption('kuendigung');
      await page.locator('#assistantNext').click();
      for (const [id, value] of Object.entries({ assistantSenderName:'Mara Weber', assistantSenderStreet:'Brunnenstraße 18', assistantSenderCity:'10119 Berlin' })) await page.locator('#'+id).fill(value);
      await page.locator('#assistantNext').click();
      await page.locator('#assistantRecipient').fill(''); await page.locator('#assistantNext').click();
      assert.equal(await page.locator('[data-assistant-step="3"]').isVisible(), true);
      await page.locator('#assistantRecipient').fill(sample.recipient);
      for (const id of ['assistantCustomerId','assistantContractId','assistantTheirReference','assistantOurReference']) await page.locator('#'+id).fill('ASS-42');
      await page.locator('#assistantNext').click();
      await page.locator('#assistantSubject').fill('Mein Assistentenbrief');
      await page.locator('#assistantSituation').fill('Ich möchte meinen Vertrag beenden.');
      await page.locator('#assistantRequest').fill('Bitte bestätigen Sie das Vertragsende.');
      await page.locator('#assistantDeadline').fill('2026-12-01');
      await page.locator('#assistantNext').click();
      await page.locator('#assistantDate').fill('2026-11-07');
      await page.locator('#assistantClosing').fill(sample.closing);
      await page.locator('#assistantSignature').fill(sample.senderName);
      await page.locator('#assistantAttachments').fill('Vertragskopie');
      await page.locator('#assistantNext').click();
      assert.equal(await page.locator('[data-assistant-step="6"]').isVisible(), true);
      await page.locator('#assistantForm button[type="submit"]').click();
      assert.equal(await page.locator('#assistantDialog').isVisible(), false);
      assert.equal(await page.locator('#subject').inputValue(), 'Mein Assistentenbrief');
      assert.match(await page.locator('#bodyText').inputValue(), /01\.12\.2026/);
      assert.equal(await page.locator('#customerId').inputValue(), 'ASS-42');
    });
    await check('Live-Prüfung verhindert Ausgabe bei fehlenden Angaben und überlanger Adresse', async () => {
      await load({ ...sample, recipient: '' }); await step('export');
      assert.equal(await page.locator('#savePdf').isDisabled(), true);
      await load({ ...sample, recipient: 'Sehr lange Firma '.repeat(500) }); await step('export');
      assert.equal(await page.locator('#savePdf').isDisabled(), true);
      await load(); await step('export'); assert.equal(await page.locator('#savePdf').isEnabled(), true);
    });
    await check('PDF, Word und Briefdatei aus der Oberfläche speichern', async () => {
      await load(); await step('export');
      const pdf = await PDFDocument.load(await download('#savePdf'));
      assert.equal(pdf.getPageCount(), 1); assert.equal(pdf.getTitle(), sample.subject);
      const docx = await download('#saveWord'); assert.equal(docx.subarray(0,2).toString(), 'PK');
      await page.locator('[data-open-dialog="fileDialog"]').click();
      const letter = JSON.parse((await download('#saveProject')).toString()).letter;
      for (const field of fields) assert.equal(letter[field], sample[field], field);
      await closeDialogs();
    });
    await check('Mehrseitigen Unicode-Brief als PDF ausgeben', async () => {
      await load({ ...sample, subject: 'Łukasz Černý – Prüfung', bodyText: Array.from({length:65},(_,i)=>`Absatz ${i+1}: ${'Vollständiger langer Inhalt. '.repeat(10)}`).join('\n\n') });
      await step('export');
      const pdf = await PDFDocument.load(await download('#savePdf'));
      assert.ok(pdf.getPageCount() > 2); return { pages: pdf.getPageCount() };
    });
    await check('PDF-Vorschau und Druckfassung in eigenem Fenster öffnen', async () => {
      await load(); await step('export');
      // Vorschau und Drucken öffnen inzwischen die erzeugte PDF-Datei in einem eigenen Fenster.
      for (const [button, status] of [['#openPreview', 'PDF-Vorschau geöffnet'], ['#printLetter', 'Fertige PDF geöffnet']]) {
        if (!await page.locator(button).isVisible()) await page.locator('.share-options').evaluate(el => { el.open = true; });
        const pending = context.waitForEvent('page');
        await page.locator(button).click();
        const popup = await pending;
        await popup.waitForURL(/^blob:/);
        await page.waitForFunction(status => document.getElementById('status').textContent.startsWith(status), status);
        const header = await page.evaluate(async url => { const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()); return String.fromCharCode(...bytes.slice(0, 5)); }, popup.url());
        assert.equal(header, '%PDF-', button);
        await popup.close();
      }
    });
    await check('Ungültige und zu große Briefdateien verändern den Brief nicht', async () => {
      await load(); await page.locator('[data-open-dialog="fileDialog"]').click();
      for (const buffer of [Buffer.from('{broken'), Buffer.from(JSON.stringify({schemaVersion:99,letter:{subject:'Verboten'}})), Buffer.alloc(2*1024*1024+1,32)]) {
        await page.evaluate(() => { document.getElementById('status').textContent = ''; });
        await page.locator('#loadProject').setInputFiles({ name:'ungueltig.json', mimeType:'application/json', buffer });
        await page.waitForFunction(() => /nicht geladen|zu groß/.test(document.getElementById('status').textContent));
        assert.equal(await page.locator('#subject').inputValue(), sample.subject);
      }
      await closeDialogs();
    });
    await check('Vollständigen Brieftext einschließlich Bezügen und Anlagen kopieren', async () => {
      await load(); await step('export'); await page.locator('.share-options').evaluate(el => {el.open=true;});
      await page.locator('#copyText').click();
      const clipboard = await page.evaluate(() => globalThis.auditClipboard);
      for (const text of [sample.subject, sample.customerId, sample.theirReference, 'Zahlungsbeleg', sample.senderName]) assert.ok(clipboard.includes(text), text);
    });
    await check('Automatisch gespeicherten Brief nach Neuladen in „Meine Briefe“ fortsetzen', async () => {
      await load(); await step('letter'); await page.locator('#previewSubject').fill('Nach Neustart vorhanden');
      await page.evaluate(() => globalThis.studioFlush()); await page.reload();
      await page.locator('#libraryPage').waitFor();
      await page.locator('#resumeActiveDocument').click();
      assert.equal(await page.locator('#subject').inputValue(), 'Nach Neustart vorhanden');
    });
    await check('Keine JavaScript-Fehler während aller Abläufe', async () => assert.deepEqual(errors, []));
  } finally { await context.close(); }
}

async function checkMigration(browser, url) {
  await check('Alte ungetrennte Browserdaten in den lokalen Arbeitsbereich übernehmen', async () => {
    const context=await browser.newContext({serviceWorkers:'block'});
    const seed={
      'din-brief-studio.v2':JSON.stringify(sample),
      'din-brief-studio.snippets.v1':JSON.stringify([{id:'old-snippet',name:'Alter Baustein',text:'Erhaltener Text'}]),
    };
    await context.addInitScript(seed=>{if(!sessionStorage.getItem('audit-seeded')){Object.entries(seed).forEach(([key,value])=>localStorage.setItem(key,value));sessionStorage.setItem('audit-seeded','1');}},seed);
    const page=await context.newPage();
    try {
      await page.goto(url);
      await page.locator('#libraryPage').waitFor();
      await page.waitForFunction(subject=>document.getElementById('subject').value===subject,sample.subject);
      assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('din-brief-studio.library.v1'))),true);
      await page.evaluate(()=>globalThis.studioFlush()); await page.reload(); await page.locator('#libraryPage').waitFor();
      await page.waitForFunction(subject=>document.getElementById('subject').value===subject,sample.subject);
    } finally {await context.close();}
  });
}

async function checkOffline(browser, url) {
  await check('Nach erstem Aufruf offline starten sowie PDF und Word erstellen',async()=>{
    const context=await browser.newContext({viewport:{width:1440,height:1000}});
    const page=await context.newPage();page.setDefaultTimeout(15000);
    try {
      await page.goto(url);await page.locator('#libraryPage').waitFor();
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
      await context.setOffline(true);await page.reload();
      await page.locator('#libraryPage').waitFor();
      await page.locator('[data-open-dialog="fileDialog"]').click();
      await page.locator('#loadProject').setInputFiles({name:'offline.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,letter:sample}))});
      await page.waitForFunction(subject=>document.getElementById('subject').value===subject,sample.subject);
      await page.locator('#fileDialog [data-close-dialog]').first().click();
      if(await page.locator('#libraryPage').isVisible())await leaveLibrary(page);
      await page.locator('[data-step="export"]').click();
      for(const id of ['savePdf','saveWord']){
        const pending=page.waitForEvent('download');await page.locator('#'+id).click();
        const file=await pending;const bytes=await fs.readFile(await file.path());
        assert.equal(bytes.subarray(0,id==='savePdf'?5:2).toString(),id==='savePdf'?'%PDF-':'PK');
      }
    }finally{await context.setOffline(false);await context.close();}
  });
}

async function main() {
  await fs.mkdir(scratch, { recursive: true });
  const current = process.env.STUDIO_PREVIEW_URL ? { url: process.env.STUDIO_PREVIEW_URL, close: async () => {} } : await serve(path.join(project,'public'));
  const browser = await chromium.launch({ channel:'msedge', headless:true });
  try {
    await workflow(browser,current.url);
    await checkMigration(browser,current.url);
    await checkOffline(browser,current.url);
    const report = { checkedAt:new Date().toISOString(), results };
    await fs.writeFile(path.join(scratch,'report.json'),JSON.stringify(report,null,2));
    const failed=results.filter(result=>!result.passed);
    console.log(JSON.stringify({ checks:results.length, passed:results.length-failed.length, failed },null,2));
    if(failed.length) process.exitCode=1;
  } finally { await browser.close(); await current.close(); }
}
if (require.main === module) main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports = { sample };
