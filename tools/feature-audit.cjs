const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');

const project = path.resolve(__dirname, '..');
const baseline = '1df53d7a0d939c22dc95d20fa41939a9ef2445bf';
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
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (path.relative(root, filename).startsWith('..')) throw new Error('outside root');
      response.setHeader('Content-Type', types[path.extname(filename)] || 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');
      response.end(await fs.readFile(filename));
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

async function check(version, name, callback) {
  try { const detail = await callback(); results.push({ version, name, passed: true, detail }); }
  catch (error) { results.push({ version, name, passed: false, error: error.message }); }
}

async function workflow(browser, version, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('din-brief-studio.authSession.v1', JSON.stringify({ uid: 'feature-audit', email: 'audit@example.invalid' }));
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async text => { globalThis.auditClipboard = text; } });
    window.print = () => { globalThis.auditPrinted = true; };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const step = key => page.locator(`[data-step="${key}"]`).click();
  const closeDialogs = () => page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(el => el.close()));
  const open = async id => {
    await closeDialogs();
    if (id !== 'fileDialog') await step(id === 'addressDialog' ? 'addresses' : 'letter');
    await page.locator(`[data-open-dialog="${id}"]`).first().click();
  };
  const load = async (letter = sample) => {
    await open('fileDialog');
    await page.locator('#loadProject').setInputFiles({ name: 'alter-brief.dinbrief.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, app: 'DIN-Brief Studio', letter })) });
    await page.waitForFunction(letter => document.getElementById('subject').value === letter.subject && document.getElementById('bodyText').value === letter.bodyText, letter, { timeout: 15000 });
    await closeDialogs();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const values = () => page.evaluate(fields => Object.fromEntries(fields.map(key => [key, document.getElementById(key).value])), fields);
  const download = async button => {
    const pending = page.waitForEvent('download');
    await page.locator(button).click();
    const file = await pending;
    return fs.readFile(await file.path());
  };
  const observations = {};
  try {
    await page.goto(url);
    await page.locator('#chooseManual').click();
    await check(version, 'Alte Briefdatei mit allen Feldern laden', async () => {
      await load();
      assert.deepEqual(await values(), Object.fromEntries(fields.map(key => [key, sample[key]])));
    });
    await check(version, 'Direkt auf dem Brief bearbeiten und Formular abgleichen', async () => {
      for (const [id, field] of [['previewSubject','subject'], ['previewBody','bodyText'], ['previewRecipient','recipient'], ['previewSignature','senderName']]) {
        const text = field === 'recipient' ? 'Neue Firma\nTeststraße 2\n10115 Berlin' : `Geänderter ${field}`;
        const target = id === 'previewBody' && await page.locator('#previewBodyField').count() ? 'previewBodyField' : id;
        await page.locator('#' + target).click();
        await page.locator('#' + target).press('Control+a');
        await page.keyboard.insertText(text);
        await page.locator('#' + target).press('Tab');
        assert.equal(await page.locator('#' + field).inputValue(), text);
      }
    });
    await check(version, 'Datum, Vertragsdaten und Anlagen speichern oder verwerfen', async () => {
      await load(); await open('detailsDialog');
      await page.locator('#customerId').fill('VERWERFEN');
      await page.locator('#cancelDetails').click();
      assert.equal(await page.locator('#customerId').inputValue(), sample.customerId);
      await open('detailsDialog');
      await page.locator('#customerId').fill('KD-NEU');
      await page.locator('#attachments').fill('Neue Anlage');
      await page.locator('#saveDetails').click();
      assert.match(await page.locator('#previewInfoBlock').textContent(), /KD-NEU/);
      assert.match(await page.locator('#previewAttachments').textContent(), /Neue Anlage/);
    });
    for (const kind of ['sender', 'recipient']) await check(version, `${kind === 'sender' ? 'Absender' : 'Empfänger'} anlegen, ändern, anwenden und löschen`, async () => {
      await load(); await open('addressDialog');
      if(await page.locator('#bookSenderTab').count())await page.locator(kind==='sender'?'#bookSenderTab':'#bookRecipientTab').click();
      const select = kind === 'sender' ? 'senderProfile' : 'recipientEntry';
      const name = kind === 'sender' ? 'senderProfileName' : 'recipientEntryName';
      const save = kind === 'sender' ? 'saveSenderProfile' : 'saveRecipientEntry';
      const remove = kind === 'sender' ? 'deleteSenderProfile' : 'deleteRecipientEntry';
      await page.locator('#' + select).selectOption('');
      await page.locator('#' + name).fill('Prüfeintrag');
      await page.locator('#' + save).click();
      const id = await page.locator('#' + select).inputValue();
      await page.locator('#' + name).fill('Geänderter Prüfeintrag');
      await page.locator('#' + save).click();
      assert.equal(await page.locator(`#${select} option[value="${id}"]`).textContent(), 'Geänderter Prüfeintrag');
      await load({ ...sample, senderName: 'Anderer Name', senderStreet: 'Anderer Weg 9', recipient: 'Andere Firma\nWeg 1\n10115 Berlin', customerId: 'ANDERS' });
      await open('addressDialog');
      if(await page.locator('#bookSenderTab').count())await page.locator(kind==='sender'?'#bookSenderTab':'#bookRecipientTab').click();
      await page.locator('#' + select).selectOption(id);
      if (kind === 'sender') { assert.equal(await page.locator('#senderName').inputValue(), sample.senderName); assert.equal(await page.locator('#senderStreet').inputValue(), sample.senderStreet); }
      else { assert.equal(await page.locator('#recipient').inputValue(), sample.recipient); assert.equal(await page.locator('#customerId').inputValue(), sample.customerId); }
      await page.locator('#' + remove).click(); await page.locator('#confirmCancel').click();
      assert.equal(await page.locator(`#${select} option[value="${id}"]`).count(), 1);
      await page.locator('#' + remove).click(); await page.locator('#confirmAccept').click();
      assert.equal(await page.locator(`#${select} option[value="${id}"]`).count(), 0);
    });
    await check(version, 'Alle 17 Briefvorlagen und passende Textvorschläge', async () => {
      await load(); await open('writingDialog');
      const keys = await page.locator('[data-template-card]').evaluateAll(els => els.map(el => el.dataset.templateCard));
      assert.equal(keys.length, 17);
      observations.templates = {};
      for (const key of keys) {
        await page.locator(`[data-template-card="${key}"]`).click();
        observations.templates[key] = await values();
        assert.ok(observations.templates[key].subject && observations.templates[key].bodyText);
      }
      const previous = await page.locator('#bodyText').inputValue();
      await page.locator('[data-context-snippet]').first().click();
      assert.ok((await page.locator('#bodyText').inputValue()).length > previous.length);
      await closeDialogs();
    });
    await check(version, 'Eigene Textbausteine anlegen, ändern, einfügen und löschen', async () => {
      await load(); await open('writingDialog');
      await page.locator('.snippet-library').evaluate(el => { el.open = true; });
      await page.locator('#snippetSelect').selectOption('');
      await page.locator('#snippetName').fill('Mein Text');
      await page.locator('#snippetText').fill('Erster Text');
      await page.locator('#saveSnippet').click();
      const id = await page.locator('#snippetSelect').inputValue();
      await page.locator('#snippetText').fill('Geänderter Textbaustein.');
      await page.locator('#saveSnippet').click();
      await page.locator('#insertSnippet').click();
      assert.ok((await page.locator('#bodyText').inputValue()).endsWith('Geänderter Textbaustein.'));
      await page.locator('#deleteSnippet').click(); await page.locator('#confirmCancel').click();
      assert.equal(await page.locator(`#snippetSelect option[value="${id}"]`).count(), 1);
      await page.locator('#deleteSnippet').click(); await page.locator('#confirmAccept').click();
      assert.equal(await page.locator(`#snippetSelect option[value="${id}"]`).count(), 0);
    });
    await check(version, 'Form A/B und unabhängige Falt- und Lochmarken', async () => {
      await load(); await step('export');
      for (const mode of ['formA', 'formB']) {
        await page.locator(`[data-layout-choice="${mode}"]`).click();
        assert.equal(await page.locator('#layoutMode').inputValue(), mode);
        assert.match(await page.locator('#letterPage').getAttribute('class'), mode === 'formA' ? /form-a/ : /form-b/);
      }
      await page.locator('#showMarks').locator('..').click();
      await page.waitForFunction(() => !document.getElementById('letterPage').classList.contains('marks-on'));
      assert.doesNotMatch(await page.locator('#letterPage').getAttribute('class'), /marks-on/);
      await page.locator('#showPunch').locator('..').click();
      await page.waitForFunction(() => !document.getElementById('letterPage').classList.contains('punch-on'));
      assert.doesNotMatch(await page.locator('#letterPage').getAttribute('class'), /punch-on/);
      await page.locator('#showMarks').locator('..').click(); await page.locator('#showPunch').locator('..').click();
    });
    for (const width of [1100, 960, 768, 390]) await check(version, `Druckmarken bei ${width} Pixel Fensterbreite erreichbar`, async () => {
      await closeDialogs(); await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.locator('#showMarks').isVisible(), true);
      assert.equal(await page.locator('#showPunch').isVisible(), true);
      if (!(await page.locator('#showMarks').isChecked())) await page.locator('#showMarks').locator('..').click();
      await page.locator('#showMarks').locator('..').click();
      assert.equal(await page.locator('#showMarks').isChecked(), false);
      await page.locator('#showMarks').locator('..').click();
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await check(version, 'Alle fünf Textabstände, Tastatur, Standard und automatische Verteilung', async () => {
      await load(); await step('letter'); await page.locator('.spacing-editor').evaluate(el => { el.open = true; });
      for (const key of ['dateSubject','subjectSalutation','salutationBody','bodyClosing','closingSignature']) {
        const output = page.locator(`[data-spacing-output="${key}"]`);
        const before = await output.textContent();
        await page.locator(`[data-spacing-key="${key}"][data-spacing-delta="1"]`).click();
        assert.notEqual(await output.textContent(), before);
        await page.locator(`[data-spacing-key="${key}"][data-spacing-delta="-1"]`).click();
        assert.equal(await output.textContent(), before);
      }
      const beforeShortcut = await page.locator('[data-spacing-output="subjectSalutation"]').textContent();
      await page.locator('#subject').press('Enter');
      assert.notEqual(await page.locator('[data-spacing-output="subjectSalutation"]').textContent(), beforeShortcut);
      await page.locator('#resetSpacing').click();
      observations.standardSpacing = await page.locator('[data-spacing-output]').allTextContents();
      await page.locator('#distributeSpacing').click();
      await page.waitForFunction(() => document.getElementById('status').textContent === 'Abstände automatisch verteilt');
      assert.notDeepEqual(await page.locator('[data-spacing-output]').allTextContents(), observations.standardSpacing);
    });
    await check(version, 'Arbeitsleiste per Maus, Tastatur und Doppelklick vergrößern', async () => {
      await load();
      const separator = page.locator('#stageResizer');
      const before = await separator.getAttribute('aria-valuenow');
      await separator.press(version === 'Aktuell' ? 'ArrowLeft' : 'ArrowRight');
      assert.ok(Number(await separator.getAttribute('aria-valuenow')) > Number(before));
      await separator.dblclick();
      assert.equal(await separator.getAttribute('aria-valuenow'), before);
      const bounds = await separator.boundingBox();
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 40);
      await page.mouse.down();
      await page.mouse.move(bounds.x + (version === 'Aktuell' ? -32 : 32), bounds.y + 40);
      await page.mouse.up();
      assert.ok(Number(await separator.getAttribute('aria-valuenow')) > Number(before));
      await separator.dblclick();
    });
    await check(version, 'Sechsstufiger Assistent mit Pflichtprüfung, Bezügen, Anlagen und Übergabe', async () => {
      await load(); await page.locator('#startAssistant').click();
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
      observations.assistant = await values();
    });
    await check(version, 'Live-Prüfung verhindert Ausgabe bei fehlenden Angaben und überlanger Adresse', async () => {
      await load({ ...sample, recipient: '' }); await step('export');
      assert.equal(await page.locator('#savePdf').isDisabled(), true);
      await load({ ...sample, recipient: 'Sehr lange Firma '.repeat(500) }); await step('export');
      assert.equal(await page.locator('#savePdf').isDisabled(), true);
      await load(); await step('export'); assert.equal(await page.locator('#savePdf').isEnabled(), true);
    });
    await check(version, 'PDF, Word und alte Briefdatei aus der Oberfläche speichern', async () => {
      await load(); await step('export');
      const pdf = await PDFDocument.load(await download('#savePdf'));
      assert.equal(pdf.getPageCount(), 1); assert.equal(pdf.getTitle(), sample.subject);
      const docx = await download('#saveWord'); assert.equal(docx.subarray(0,2).toString(), 'PK');
      await open('fileDialog');
      const letter = JSON.parse((await download('#saveProject')).toString()).letter;
      for (const field of fields) assert.equal(letter[field], sample[field]);
      observations.letter = letter;
    });
    await check(version, 'Mehrseitigen Unicode-Brief als PDF ausgeben', async () => {
      await load({ ...sample, subject: 'Łukasz Černý – Prüfung', bodyText: Array.from({length:65},(_,i)=>`Absatz ${i+1}: ${'Vollständiger langer Inhalt. '.repeat(10)}`).join('\n\n') });
      await step('export');
      const pdf = await PDFDocument.load(await download('#savePdf'));
      assert.ok(pdf.getPageCount() > 2); observations.longPages = pdf.getPageCount();
    });
    await check(version, 'Separate Briefvorschau und Druckfunktion öffnen', async () => {
      await load(); await step('export');
      const pending = context.waitForEvent('page');
      await page.locator('#openPreview').click();
      const popup = await pending;
      await popup.locator('#previewSubject').waitFor();
      assert.equal(await popup.locator('#previewSubject').textContent(), sample.subject);
      assert.equal(await popup.locator('[contenteditable]').count(), 0);
      await popup.close();
      await page.locator('#printLetter').click();
      assert.equal(await page.evaluate(() => globalThis.auditPrinted), true);
    });
    await check(version, 'Ungültige und zu große Briefdateien verändern den Brief nicht', async () => {
      await load(); await open('fileDialog');
      for (const buffer of [Buffer.from('{broken'), Buffer.from(JSON.stringify({schemaVersion:99,letter:{subject:'Verboten'}})), Buffer.alloc(2*1024*1024+1,32)]) {
        await page.locator('#loadProject').setInputFiles({ name:'ungueltig.json', mimeType:'application/json', buffer });
        await page.waitForFunction(() => /nicht geladen|zu groß/.test(document.getElementById('status').textContent));
        assert.equal(await page.locator('#subject').inputValue(), sample.subject);
      }
      await closeDialogs();
    });
    await check(version, 'Vollständigen Brieftext einschließlich Bezügen und Anlagen kopieren', async () => {
      await load(); await step('export'); await page.locator('.share-options').evaluate(el => {el.open=true;});
      await page.locator('#copyText').click();
      observations.clipboard = await page.evaluate(() => globalThis.auditClipboard);
      for (const text of [sample.subject, sample.customerId, sample.theirReference, 'Zahlungsbeleg', sample.senderName]) assert.ok(observations.clipboard.includes(text));
    });
    await check(version, 'Automatisch gespeicherten Brief nach Neuladen fortsetzen', async () => {
      await load(); await step('letter'); await page.locator('#subject').fill('Nach Neustart vorhanden');
      await page.waitForTimeout(350); await page.reload();
      await page.waitForFunction(() => document.getElementById('subject').value === 'Nach Neustart vorhanden');
      if (await page.locator('#startDialog').isVisible()) await page.locator('#continueDraft').click();
      assert.equal(await page.locator('#subject').inputValue(), 'Nach Neustart vorhanden');
    });
    await check(version, 'Keine JavaScript-Fehler während aller Abläufe', async () => assert.deepEqual(errors, []));
    return observations;
  } finally { await context.close(); }
}

async function checkMigration(browser, url) {
  for (const legacy of [false, true]) await check('Datenübernahme', legacy ? 'Alte ungetrennte Browserdaten in den lokalen Arbeitsbereich übernehmen' : 'Vorhandene kontogetrennte Browserdaten vollständig weiterverwenden', async () => {
    const context=await browser.newContext({serviceWorkers:'block'});
    const uid=legacy?'local':'old-account';
    const key=base=>legacy?base:`${base}.account.${uid}`;
    const seed={
      [key('din-brief-studio.v2')]:JSON.stringify(sample),
      [key('din-brief-studio.senderProfiles.v1')]:JSON.stringify([{id:'old-sender',name:'Alter Absender',senderName:sample.senderName}]),
      [key('din-brief-studio.recipients.v1')]:JSON.stringify([{id:'old-recipient',name:'Alter Empfänger',recipient:sample.recipient}]),
      [key('din-brief-studio.snippets.v1')]:JSON.stringify([{id:'old-snippet',name:'Alter Baustein',text:'Erhaltener Text'}]),
      'din-brief-studio.v2.account.other-account':JSON.stringify({...sample,subject:'Anderes Konto bleibt getrennt'}),
    };
    if(!legacy) seed['din-brief-studio.authSession.v1']=JSON.stringify({uid,email:'alt@example.invalid'});
    await context.addInitScript(seed=>Object.entries(seed).forEach(([key,value])=>localStorage.setItem(key,value)),seed);
    const page=await context.newPage();
    try {
      await page.goto(url);
      await page.waitForFunction(subject=>document.getElementById('subject').value===subject,sample.subject);
      assert.equal(await page.locator('#senderProfile option[value="old-sender"]').count(),1);
      assert.equal(await page.locator('#recipientEntry option[value="old-recipient"]').count(),1);
      assert.equal(await page.locator('#snippetSelect option[value="old-snippet"]').count(),1);
      const other=await page.evaluate(()=>JSON.parse(localStorage.getItem('din-brief-studio.v2.account.other-account')));
      assert.equal(other.subject,'Anderes Konto bleibt getrennt');
      assert.equal(await page.evaluate(key=>Boolean(localStorage.getItem(key)),`din-brief-studio.library.v1.account.${uid}`),true);
    } finally {await context.close();}
  });
}

async function checkOffline(browser, version, url) {
  await check(version,'Nach erstem Aufruf offline starten sowie PDF und Word erstellen',async()=>{
    const context=await browser.newContext();
    await context.addInitScript(()=>{
      localStorage.setItem('din-brief-studio.authSession.v1',JSON.stringify({uid:'offline-audit',email:'offline@example.invalid'}));
    });
    const page=await context.newPage();page.setDefaultTimeout(15000);
    try {
      await page.goto(url);await page.locator('#chooseManual').click();
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
      await context.setOffline(true);await page.reload();
      await page.waitForFunction(()=>document.body.classList.contains('authenticated'));
      if(await page.locator('#startDialog').isVisible()) await page.locator('#chooseManual').click();
      await page.locator('[data-open-dialog="fileDialog"]').click();
      await page.locator('#loadProject').setInputFiles({name:'offline.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,letter:sample}))});
      await page.waitForFunction(subject=>document.getElementById('subject').value===subject,sample.subject);
      await page.locator('#fileDialog [data-close-dialog]').click();
      await page.locator('[data-step="export"]').click();
      for(const id of ['savePdf','saveWord']){
        const pending=page.waitForEvent('download');await page.locator('#'+id).click();
        const file=await pending;const bytes=await fs.readFile(await file.path());
        assert.equal(bytes.subarray(0,id==='savePdf'?5:2).toString(),id==='savePdf'?'%PDF-':'PK');
      }
    }finally{await context.close();}
  });
}

async function main() {
  await fs.mkdir(scratch, { recursive: true });
  const root = path.join(scratch, 'original');
  const names = execFileSync('git', ['ls-tree','-r','--name-only',baseline,'public'], { cwd:project, encoding:'utf8' }).trim().split(/\r?\n/);
  for (const name of names) { const target=path.join(root,name); await fs.mkdir(path.dirname(target),{recursive:true}); await fs.writeFile(target,execFileSync('git',['show',`${baseline}:${name}`],{cwd:project,maxBuffer:32*1024*1024})); }
  const original = await serve(path.join(root,'public'));
  const current = await serve(path.join(project,'public'));
  const browser = await chromium.launch({ channel:'msedge', headless:true });
  try {
    const before = await workflow(browser,'Ursprünglich',original.url);
    const after = await workflow(browser,'Aktuell',current.url);
    for (const key of Object.keys(before)) await check('Vergleich', key, () => assert.deepEqual(key==='letter' ? Object.fromEntries(Object.keys(before[key]).map(field=>[field,after[key]?.[field]])) : after[key], before[key]));
    await checkMigration(browser,current.url);
    await checkOffline(browser,'Ursprünglich',original.url);
    await checkOffline(browser,'Aktuell',current.url);
    const report = { baseline, checkedAt:new Date().toISOString(), results };
    await fs.writeFile(path.join(scratch,'report.json'),JSON.stringify(report,null,2));
    const failed=results.filter(result=>!result.passed);
    console.log(JSON.stringify({ checks:results.length, passed:results.length-failed.length, failed },null,2));
    if(failed.length) process.exitCode=1;
  } finally { await browser.close(); await original.close(); await current.close(); }
}
if (require.main === module) main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports = { sample };
