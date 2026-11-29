const {startBlank,leaveLibrary,clickDocumentAction}=require('./navigation-test-helpers.cjs');
const { chromium } = require('playwright-core');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createFixtures}=require('./assets-fixtures.cjs');

async function inspect(page, name, width) {
  const result = await page.evaluate(() => {
    const scope = [...document.querySelectorAll('dialog[open]')].at(-1) || document.querySelector('.workspace');
    const bounds = scope.getBoundingClientRect();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const entries = [];
    const clipped = [];
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      const element = node.parentElement;
      if (!text || element.closest('.letter-page,.sr-only,.visually-hidden,script,style,option,[aria-hidden="true"]')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      const css = getComputedStyle(element);
      if (!rect.width || !rect.height || css.visibility === 'hidden') continue;
      const entry = { text: text.slice(0, 180), font: parseFloat(css.fontSize), selector: element.id ? '#' + element.id : element.tagName.toLowerCase() + '.' + [...element.classList].join('.') };
      entries.push(entry);
      const component = element.closest('.step-inspector,.preview-tools,.document-toolbar,.studio-topbar,dialog') || scope;
      const componentBounds = component.getBoundingClientRect();
      if (rect.left < componentBounds.left - 3 || rect.right > componentBounds.right + 3) clipped.push(entry);
    }
    const controls = [...scope.querySelectorAll('input,select,textarea,button')].filter(el => el.getClientRects().length && !el.closest('.letter-page,.sr-only,.visually-hidden') && !['checkbox','radio','file'].includes(el.type)).map(el => ({ id: el.id, font: parseFloat(getComputedStyle(el).fontSize) }));
    return { count: entries.length, minimumFont: Math.min(...entries.map(entry => entry.font)), smallText: entries.filter(entry => entry.font < 14), smallControls: controls.filter(entry => entry.font < 16 && entry.id !== 'documentTitle'), clipped, pageOverflow: document.documentElement.scrollWidth > innerWidth + 3 };
  });
  return { name, width, ...result };
}

async function main() {
  const fixtures=await createFixtures();
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const views = [];
  const errors = [];
  try {
    for (const width of [1440, 1100, 960, 768, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(process.env.STUDIO_PREVIEW_URL || 'http://127.0.0.1:4173');
      await page.locator('#libraryPage').waitFor();
      views.push(await inspect(page, 'Einstieg', width));
      await startBlank(page);
      for (const step of ['addresses', 'letter', 'export']) {
        await page.locator(`[data-step="${step}"]`).click();
        if (step === 'letter') await page.locator('.spacing-editor').evaluate(el => { el.open = true; });
        if (step === 'export') await page.locator('.share-options').evaluate(el => { el.open = true; });
        views.push(await inspect(page, step, width));
        if(step==='export'){
          await page.locator('#printOptions').evaluate(el=>{el.open=true;});
          views.push(await inspect(page,'Druckeinstellungen',width));
          await page.locator('#printOptions').evaluate(el=>{el.open=false;});
        }
        if(step==='addresses'){
          await page.locator('#openAddressBuilder').click();views.push(await inspect(page,'Adresse zusammensetzen',width));await page.locator('.address-builder-addition').evaluate(el=>{el.open=true;});
          await page.locator('#addressBuilderKind').selectOption('postbox');
          await page.locator('#addressBuilderName').fill('Beispiel GmbH');
          await page.locator('#addressBuilderRoute').fill('10 64 38');
          await page.locator('#addressBuilderPostal').fill('53225');
          await page.locator('#addressBuilderCity').fill('Bonn');
          views.push(await inspect(page,'Postfachanschrift eingeben',width));
          await page.locator('#addressBuilderKind').selectOption('international');
          await page.locator('#addressBuilderLocality').fill('London SW1A 2AA');
          await page.locator('#addressBuilderCountry').fill('United Kingdom');
          views.push(await inspect(page,'Auslandsanschrift eingeben',width));await page.locator('#applyBuiltAddress').click();
          await page.locator('#addressSenderTab').click();views.push(await inspect(page,'Absender',width));await page.locator('#senderWindowOptions').evaluate(el=>{el.open=true;});
          await page.locator('.sender-country-options').evaluate(el=>{el.open=true;});
          await page.locator('#senderCountry').fill('Deutschland');
          await page.locator('#senderWindowLine').fill('Meine eigene Absenderzeile');
          views.push(await inspect(page,'Eigene Absenderzeile und Land',width));
        }
        if(step==='letter'){
          await page.locator('#toggleInspector').click();views.push(await inspect(page,'Briefgestaltung öffnen',width));
          await page.locator('#bodyEditorField').fill('Das ist ein Rechtschreibfeler.');
          await page.locator('#checkSpelling').click();
          await page.waitForFunction(()=>document.getElementById('spellingSuggestions').childElementCount>0);
          await page.locator('.personal-words').evaluate(el=>{el.open=true;});
          views.push(await inspect(page,'Rechtschreibkorrektur',width));
          await page.locator('#closeSpelling').click();
          await page.locator('#attachmentOptions').evaluate(el=>{el.open=true;});
          await page.locator('#attachmentFileInput').setInputFiles({name:'Zahlungsnachweis-fuer-meinen-Vertrag-2026.png',mimeType:'image/png',buffer:fixtures.image});
          await page.waitForFunction(()=>document.querySelectorAll('.attachment-file-row').length===1);
          views.push(await inspect(page,'Anlagendateien',width));
          await page.locator('[data-file-action="open"]').click();
          views.push(await inspect(page,'Anlagenbild ansehen',width));
          await page.locator('#assetPreviewDialog [data-close-dialog]').click();
          await page.locator('#letterheadOptions').evaluate(el=>{el.open=true;});
          await page.locator('#letterheadEnabled').check();
          await page.locator('#letterheadTitle').fill('Mara Weber');
          await page.locator('#letterheadFooter').fill('Mara Weber · Berlin\nKontakt: mara@example.invalid');
          await page.locator('#logoFileInput').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:fixtures.logo});
          await page.waitForFunction(()=>document.getElementById('logoImagePreview').naturalWidth>0);
          views.push(await inspect(page,'Eigenen Briefkopf gestalten',width));
          await page.locator('#signatureOptions').evaluate(el=>{el.open=true;});
          await page.locator('#signatureFileInput').setInputFiles({name:'unterschrift.png',mimeType:'image/png',buffer:fixtures.signature});
          await page.waitForFunction(()=>document.getElementById('signatureImagePreview').naturalWidth>0);
          views.push(await inspect(page,'Bildunterschrift',width));
        }
      }
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine && !document.getElementById('connectionStatus').hidden);
      views.push(await inspect(page, 'Offline', width));
      await context.setOffline(false);
      for (const id of ['fileDialog', 'detailsDialog', 'accountDialog', 'confirmDialog']) {
        await page.evaluate(id => {
          document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
          document.getElementById(id).showModal();
          if (id === 'confirmDialog') document.getElementById('confirmDialogMessage').textContent = 'Der gespeicherte Eintrag wird gelöscht. Deine Briefe bleiben erhalten.';
        }, id);
        views.push(await inspect(page, id, width));
      }
      await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
      await page.locator('#openLibrary').click();
      views.push(await inspect(page, 'libraryDialog', width));
      await clickDocumentAction(page.locator('[data-document-action="filing"]').first());
      views.push(await inspect(page,'Ablage bearbeiten',width));
      await page.locator('#filingGroup').fill('Verträge und Versicherungen');
      await page.locator('#filingStatus').selectOption('sent');
      await page.locator('#filingReminderOptions').evaluate(el=>{el.open=true;});
      await page.locator('#filingReminderDate').fill('2026-01-01');
      await page.locator('#filingReminderNote').fill('Bei der Versicherung wegen der ausstehenden Antwort nachfragen.');
      await page.locator('#filingAwaitingReply').check();
      views.push(await inspect(page,'Erinnerung und offene Antwort',width));
      await page.locator('#saveFiling').click();
      await page.waitForFunction(()=>!document.getElementById('filingDialog').open);
      await page.locator('.library-sort-options').evaluate(el=>{el.open=true;});
      await page.locator('#libraryGroupFilter').selectOption('group:Verträge und Versicherungen');
      await page.locator('#libraryStatusFilter').selectOption('waiting');
      views.push(await inspect(page,'Gruppen und Briefstatus filtern',width));
      await page.locator('#resetLibraryFilters').click();
      await page.locator('#showReminders').click();
      views.push(await inspect(page,'Erinnerungen in der Ablage',width));
      await page.locator('#showTrash').click();
      views.push(await inspect(page, 'Papierkorb', width));
      await page.locator('#showActiveDocuments').click();
      await clickDocumentAction(page.locator('[data-document-action="history"]').first());
      views.push(await inspect(page, 'Frühere Fassungen', width));
      await page.locator('.history-extra').evaluate(el=>{el.open=true;});
      views.push(await inspect(page, 'Briefangaben einer Fassung', width));
      await page.locator('#historyDialog [data-close-dialog]').click();
      await clickDocumentAction(page.locator('[data-document-action="trash"]').first());
      await page.locator('#confirmAccept').click();
      await page.locator('#showTrash').click();
      views.push(await inspect(page, 'Papierkorb mit Brief', width));
      await clickDocumentAction(page.locator('[data-document-action="restore"]').first());
      await leaveLibrary(page);
      await page.locator('[data-step="letter"]').click();
      await page.locator('#bodyEditorField').fill('Diesen Text möchte ich behalten.');
      await page.locator('#openTemplates').click();views.push(await inspect(page,'Briefvorlagen',width));await page.locator('[data-template-card="widerruf"]').click();await page.locator('#templateGuidance').evaluate(el=>{el.open=true;});views.push(await inspect(page,'Hinweise und Quellen',width));await page.locator('#templateCategory').selectOption('Gerichte');await page.locator('[data-template-card="gericht-unterlagen"]').click();views.push(await inspect(page,'Gerichtsvorlage mit Einreichungshinweisen',width));await page.locator('#snippetsTab').click();views.push(await inspect(page,'Textbausteine',width));await page.locator('#letterheadsTab').click();views.push(await inspect(page,'Eigene Briefköpfe',width));await page.locator('#managedHeadName').fill('Privat');await page.locator('#managedHeadTitle').fill('Mara Weber – Briefkopf für private Schreiben');await page.locator('#managedHeadContact').fill('mara@example.invalid · Berlin');views.push(await inspect(page,'Briefkopf bearbeiten',width));await page.locator('#letterTemplatesTab').click();await page.locator('#confirmAccept').click();
      await page.locator('#templateCategory').selectOption('');await page.locator('[data-template-card="kuendigung"]').click();
      await page.locator('#replaceFromTemplate').click();await page.locator('#confirmAccept').click();
      views.push(await inspect(page, 'Vorlagenwechsel zurücknehmen', width));
      await page.locator('#openLibrary').click();await page.locator('#newDocumentMore').click();await page.locator('#startAssistant').click();
      for (let step = 1; step <= 6; step++) {
        views.push(await inspect(page, `Assistent ${step}`, width));
        if (step === 1) await page.locator('#assistantTemplate').selectOption('kuendigung');
        if (step === 2) {
          await page.locator('#assistantSenderName').fill('Mara Weber');
          await page.locator('#assistantSenderStreet').fill('Brunnenstraße 18');
          await page.locator('#assistantSenderCity').fill('10119 Berlin');
        }
        if (step === 3) await page.locator('#assistantRecipient').fill('Nordlicht Mobilfunk GmbH\nHafenstraße 12\n20457 Hamburg');
        if (step === 4) {
          await page.locator('#assistantSituation').fill('Ich möchte meinen Vertrag beenden.');
          await page.locator('#assistantRequest').fill('Bitte bestätigen Sie das Vertragsende.');
        }
        if (step === 5) {
          await page.locator('#assistantDate').fill('2026-11-07');
          await page.locator('#assistantClosing').fill('Mit freundlichen Grüßen');
          await page.locator('#assistantSignature').fill('Mara Weber');
        }
        if (step < 6) await page.locator('#assistantNext').click();
      }
      await context.close();
    }
    const failures = views.filter(view => view.smallText.length || view.smallControls.length || view.clipped.length || view.pageOverflow);
    const output = path.resolve(__dirname, '../../tmp/readability-audit.json');
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, JSON.stringify({ views, errors }, null, 2));
    console.log(JSON.stringify({ views: views.length, minimumFont: Math.min(...views.map(view => view.minimumFont)), failures, errors }));
    if (failures.length || errors.length) process.exitCode = 1;
  } finally { await browser.close(); }
}
module.exports={inspect};
if(require.main===module)main().catch(error => { console.error(error); process.exitCode = 1; });
