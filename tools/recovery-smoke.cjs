const { chromium, _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { sample } = require('./feature-audit.cjs');
const project = path.resolve(__dirname, '..');

async function workflow(page, context, save, directory) {
  page.setDefaultTimeout(12000);
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  context.on('request', request => { if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:')) external.push(request.url()); });
  const { bodyDocumentText } = await import('../public/letter-text.js');
  const bodyDocument = { type:'doc', content:[{type:'paragraph',content:[{type:'text',text:'Bitte '},{type:'text',text:'prüfen',marks:[{type:'strong'}]},{type:'text',text:' Sie meinen Brief.'}]}] };
  const letter = {...sample,bodyDocument,bodyText:bodyDocumentText(bodyDocument),bodyFont:'serif',bodyFontSize:14};
  const close = id => page.locator('#'+id+' [data-close-dialog]').click();
  const file = () => page.locator('[data-open-dialog="fileDialog"]').click();
  const library = () => page.locator('#openLibrary').click();
  const row = () => page.locator('.document-row').filter({hasText:'Fassungen-Test'}).first();
  const history = async () => { await file(); await page.locator('#openHistory').click(); };
  const original = async () => {
    assert.equal(await page.locator('#subject').inputValue(),letter.subject);
    assert.equal(await page.locator('#bodyText').inputValue(),letter.bodyText);
    assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');
    assert.equal(await page.locator('#bodyFont').inputValue(),'serif');
    assert.equal(await page.locator('#bodyFontSize').inputValue(),'14');
    assert.equal(await page.locator('#documentTitle').inputValue(),'Fassungen-Test');
  };
  await page.locator('#chooseManual').click();
  await file();
  await page.locator('#loadProject').setInputFiles({name:'alt.dinbrief.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,letter}))});
  await page.waitForFunction(()=>document.getElementById('subject').value==='Bitte um Bearbeitung');
  await close('fileDialog'); await page.locator('[data-step="letter"]').click();
  await page.locator('#documentTitle').fill('Fassungen-Test');
  await history(); await page.locator('#saveVersion').click();
  await page.locator('.history-entry').filter({hasText:'Selbst gesichert'}).waitFor();
  assert.equal(await page.locator('#historyPreview strong').textContent(),'prüfen');
  assert.match(await page.locator('#historyPreview p').first().evaluate(el=>getComputedStyle(el).fontFamily),/Source Serif 4/);
  assert.ok(await page.locator('#historyPreview p').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))>=18);
  await page.evaluate(()=>document.fonts.ready);
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge))) await page.screenshot({path:path.join(directory,'fassungen.png')});
  await close('historyDialog');
  await page.locator('#subject').fill('Späterer Betreff');
  await page.locator('#bodyEditorField').fill('Ein späterer Text.');
  await page.locator('#bodyFontSize').selectOption('12');
  await page.locator('#documentTitle').fill('Späterer Name');
  await history(); await page.locator('.history-entry').filter({hasText:'Selbst gesichert'}).first().click();
  assert.ok((await page.locator('#historyMetadata').textContent()).includes('14 Punkt'));
  await page.locator('#restoreVersion').click(); await page.locator('#confirmCancel').click();
  assert.equal(await page.locator('#subject').inputValue(),'Späterer Betreff');
  await page.locator('#restoreVersion').click(); await page.locator('#confirmAccept').click();
  await original();
  await page.locator('#undoMajorChange').click();
  assert.equal(await page.locator('#bodyText').inputValue(),'Ein späterer Text.');
  await history(); await page.locator('.history-entry').filter({hasText:'Selbst gesichert'}).first().click();
  await page.locator('#restoreVersion').click(); await page.locator('#confirmAccept').click(); await original();
  await page.locator('[data-open-dialog="writingDialog"]').click();
  await page.locator('[data-template-card="kuendigung"]').click(); await close('writingDialog');
  assert.notEqual(await page.locator('#subject').inputValue(),letter.subject);
  await page.locator('#undoMajorChange').click(); await original();
  await page.locator('[data-step="addresses"]').click();
  await page.locator('[data-open-dialog="addressDialog"]').click();
  await page.locator('#bookSenderTab').click();await page.locator('#senderProfileName').fill('Prüfabsender'); await page.locator('#saveSenderProfile').click();
  const senderId=await page.locator('#senderProfile').inputValue(); await close('addressDialog');
  await page.locator('#addressSenderTab').click();await page.locator('#senderStreet').fill('Andere Straße 20');
  await page.locator('[data-open-dialog="addressDialog"]').click();
  await page.locator('#senderProfile').selectOption(senderId); await close('addressDialog');
  assert.equal(await page.locator('#senderStreet').inputValue(),letter.senderStreet);
  await page.locator('#undoMajorChange').click(); assert.equal(await page.locator('#senderStreet').inputValue(),'Andere Straße 20');
  await page.locator('[data-open-dialog="addressDialog"]').click();
  await page.locator('#bookRecipientTab').click();await page.locator('#recipientEntryName').fill('Prüfempfänger'); await page.locator('#saveRecipientEntry').click();
  const recipientId=await page.locator('#recipientEntry').inputValue(); await close('addressDialog');
  await page.locator('#addressRecipientTab').click();await page.locator('#recipient').fill('Andere Firma\nPostfach 22\n10115 Berlin');
  await page.locator('[data-open-dialog="addressDialog"]').click();
  await page.locator('#recipientEntry').selectOption(recipientId); await close('addressDialog');
  assert.equal(await page.locator('#recipient').inputValue(),letter.recipient);
  await page.locator('#undoMajorChange').click(); assert.match(await page.locator('#recipient').inputValue(),/^Andere Firma/);
  await page.locator('[data-step="letter"]').click();
  await page.locator('[data-open-dialog="detailsDialog"]').click();
  await page.locator('#contractId').fill('NEUE-NUMMER'); await page.locator('#saveDetails').click();
  assert.equal(await page.locator('#contractId').inputValue(),'NEUE-NUMMER');
  await page.locator('#undoMajorChange').click(); assert.equal(await page.locator('#contractId').inputValue(),letter.contractId);
  await library();
  await row().locator('[data-document-action="trash"]').click(); await page.locator('#confirmCancel').click();
  assert.equal(await row().count(),1);
  await row().locator('[data-document-action="trash"]').click(); await page.locator('#confirmAccept').click();
  assert.equal(await row().count(),0);
  assert.notEqual(await page.locator('#documentTitle').inputValue(),'Fassungen-Test');
  await page.locator('#showTrash').click(); assert.equal(await row().count(),1);
  await row().locator('[data-document-action="restore"]').click();
  await row().locator('.document-open').click(); await original();
  await library(); await row().locator('[data-document-action="trash"]').click(); await page.locator('#confirmAccept').click();
  await close('libraryDialog'); await page.reload();
  await page.locator('#chooseManual').click();
  assert.notEqual(await page.locator('#documentTitle').inputValue(),'Fassungen-Test');
  await library(); await page.locator('#showTrash').click(); assert.equal(await row().count(),1);
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge)))await page.screenshot({path:path.join(directory,'papierkorb.png')});
  const archive=JSON.parse((await save(page,'exportWorkspace','sicherung-mit-fassungen.json')).toString());
  assert.equal(archive.schemaVersion,4);
  const trashed=archive.documents.filter(item=>item.deletedAt);
  assert.equal(trashed.length,1); assert.ok(trashed[0].revisions.length>=3);
  assert.ok(JSON.stringify(trashed[0].revisions).includes('strong'));
  await page.locator('#importWorkspace').setInputFiles({name:'sicherung.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(archive))});
  await page.locator('#confirmAccept').click();
  await page.waitForFunction(()=>document.querySelectorAll('.document-summary').length===2);
  await row().locator('[data-document-action="purge"]').click(); await page.locator('#confirmCancel').click();
  assert.equal(await page.locator('.document-summary').count(),2);
  await row().locator('[data-document-action="purge"]').click(); await page.locator('#confirmAccept').click();
  assert.equal(await page.locator('.document-summary').count(),1);
  const finalArchive=JSON.parse((await save(page,'exportWorkspace','abschlusssicherung.json')).toString());
  const finalTrash=finalArchive.documents.find(item=>item.deletedAt);
  assert.equal(finalTrash.title,'Fassungen-Test'); assert.ok(finalTrash.revisions.length>=3);
  assert.notEqual(finalTrash.id,trashed[0].id);
  assert.notEqual(finalTrash.revisions[0].id,trashed[0].revisions[0].id);
  await close('libraryDialog');
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge))){
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true); await page.reload();
    await page.locator('#chooseManual').click();
    await library();await page.locator('#showTrash').click();await row().locator('[data-document-action="restore"]').click();
    await row().locator('[data-document-action="history"]').click();
    assert.ok(await page.locator('.history-entry').count()>3);
    await close('historyDialog');await row().locator('.document-open').click();await original();await context.setOffline(false);
  }
  await page.evaluate(()=>globalThis.studioFlush());
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  return {history:'passed',restore:'passed',majorChanges:'passed',trash:'passed',backup:'passed',permanentDeletion:'passed',externalRequests:external.length,errors};
}

async function main(){
  const packaged=process.argv.includes('--packaged'),native=packaged||process.argv.includes('--native');
  await fs.mkdir(path.join(project,'tmp/recovery'),{recursive:true});
  const directory=await fs.mkdtemp(path.join(project,'tmp/recovery/',native?'windows-':'browser-'));
  let result;
  if(native){
    const options={executablePath:path.join(project,packaged?'release/win-unpacked/DIN-Brief Studio.exe':'node_modules/electron/dist/electron.exe'),args:packaged?[]:[project],env:{...process.env,DIN_BRIEF_TEST_PROFILE:directory}};
    const electron=await _electron.launch(options);
    try{
      const page=await electron.firstWindow();
      await electron.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
      const save=async(page,id,name)=>{
        const filename=path.join(directory,name);await electron.evaluate(({dialog},filename)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:filename});},filename);
        await page.locator('#'+id).click();await page.waitForFunction(()=>document.getElementById('status').textContent==='Vollständige Sicherung gespeichert');return fs.readFile(filename);
      };
      result=await workflow(page,page.context(),save,directory);
    }finally{await electron.close();}
    const restarted=await _electron.launch(options);
    try{
      const page=await restarted.firstWindow();await page.waitForFunction(()=>Boolean(globalThis.studioFlush));
      await page.locator('#chooseManual').click();
      assert.notEqual(await page.locator('#documentTitle').inputValue(),'Fassungen-Test');
      await page.locator('#openLibrary').click();await page.locator('#showTrash').click();assert.equal(await page.locator('.document-summary').count(),1);
      await page.locator('[data-document-action="restore"]').click();
      const row=page.locator('.document-row').filter({hasText:'Fassungen-Test'}).first();
      await row.locator('[data-document-action="history"]').click();assert.ok(await page.locator('.history-entry').count()>3);
      await page.locator('#historyDialog [data-close-dialog]').click();await row.locator('.document-open').click();
      assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');result.restart='passed';
    }finally{await restarted.close();}
  }else{
    const browser=await chromium.launch({channel:'msedge',headless:true});
    try{
      const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
      await page.goto(process.env.STUDIO_PREVIEW_URL||'http://127.0.0.1:4173');
      const save=async(page,id,name)=>{const pending=page.waitForEvent('download');await page.locator('#'+id).click();const download=await pending;const bytes=await fs.readFile(await download.path());await fs.writeFile(path.join(directory,name),bytes);return bytes;};
      result=await workflow(page,context,save,directory);
    }finally{await browser.close();}
  }
  await fs.writeFile(path.join(directory,'pruefung.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({native,packaged,directory,...result}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
