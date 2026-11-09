const {startBlank,leaveLibrary,openLibraryBackup}=require('./navigation-test-helpers.cjs');
const {chromium,_electron}=require('playwright-core');
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {PDFDocument}=require('pdf-lib');
const {sample}=require('./feature-audit.cjs');
const {createFixtures,unzipStored}=require('./assets-fixtures.cjs');
const project=path.resolve(__dirname,'..');
async function workflow(page,context,save,directory){
  page.setDefaultTimeout(15000);
  const errors=[],external=[];page.on('pageerror',error=>errors.push(error.message));
  context.on('request',request=>{if(/^https?:/.test(request.url())&&!request.url().startsWith('http://127.0.0.1:'))external.push(request.url());});
  const fixtures=await createFixtures();
  const upload=async(id,name,bytes)=>{await page.locator('#'+id).setInputFiles({name,mimeType:name.endsWith('.pdf')?'application/pdf':'image/png',buffer:bytes});};
  const close=id=>page.locator('#'+id+' [data-close-dialog]').click();
  const file=()=>page.locator('[data-open-dialog="fileDialog"]').click();
  const refRows=()=>page.locator('.attachment-file-row');
  await startBlank(page);await file();
  await upload('loadProject','alt.dinbrief.json',Buffer.from(JSON.stringify({schemaVersion:1,letter:sample})));
  await page.waitForFunction(()=>document.getElementById('subject').value==='Bitte um Bearbeitung');await close('fileDialog');
  await page.locator('[data-step="letter"]').click();if(!await page.locator('.step-inspector').isVisible())await page.locator('#toggleInspector').click();await page.locator('#documentTitle').fill('Anlagen und Briefkopf');
  await page.locator('#letterheadOptions').evaluate(el=>{el.open=true;});
  await page.locator('#letterheadEnabled').check();
  await page.locator('#letterheadTitle').fill('Mara Weber');await page.locator('#letterheadSubtitle').fill('Fotografie und Gestaltung');await page.locator('#letterheadContact').fill('mara@example.invalid');await page.locator('#letterheadFooter').fill('Mara Weber · Berlin\nKontakt: mara@example.invalid');
  await upload('logoFileInput','logo.png',fixtures.logo);
  await page.waitForFunction(()=>!document.getElementById('previewLogo').hidden&&document.getElementById('previewLogo').complete&&document.getElementById('previewLogo').naturalWidth>0);
  await page.locator('#openTemplates').click();await page.locator('#letterheadsTab').click();await page.locator('#newLetterhead').click();
  await page.locator('#managedHeadName').fill('Mein Briefkopf');await page.locator('#managedHeadTitle').fill('Mara Weber');await page.locator('#managedHeadSubtitle').fill('Fotografie und Gestaltung');await page.locator('#managedHeadContact').fill('mara@example.invalid');await page.locator('#managedHeadFooter').fill('Mara Weber · Berlin\nKontakt: mara@example.invalid');await upload('managedLogoFile','logo.png',fixtures.logo);await page.locator('#saveLetterhead').click();await page.locator('#templatesBack').click();
  await page.waitForFunction(()=>document.getElementById('letterheadTemplate').options.length===2);
  const templateId=await page.locator('#letterheadTemplate option').nth(1).getAttribute('value');assert.ok(templateId);
  await page.locator('#letterheadTitle').fill('Zwischenstand');await page.locator('#letterheadTemplate').selectOption(templateId);await page.locator('#applyLetterhead').click();
  assert.equal(await page.locator('#letterheadTitle').inputValue(),'Mara Weber');
  await page.locator('#signatureOptions').evaluate(el=>{el.open=true;});await upload('signatureFileInput','unterschrift.png',fixtures.signature);
  await page.waitForFunction(()=>!document.getElementById('previewSignatureImage').hidden&&document.querySelector('#previewSignatureImage img').naturalWidth>0);
  await page.locator('#attachmentOptions').evaluate(el=>{el.open=true;});
  await upload('attachmentFileInput','unterlagen.pdf',fixtures.pdf);await page.waitForFunction(()=>document.querySelectorAll('.attachment-file-row').length===1);
  await upload('attachmentFileInput','beleg.png',fixtures.image);await page.waitForFunction(()=>document.querySelectorAll('.attachment-file-row').length===2);
  assert.equal(await page.locator('#attachments').inputValue(),sample.attachments);
  await refRows().nth(1).locator('[data-file-action="up"]').click();assert.equal(await refRows().first().locator('strong').textContent(),'beleg.png');
  await refRows().first().locator('[data-file-action="open"]').click();await page.locator('#assetPreviewDialog[open]').waitFor();
  await page.waitForFunction(()=>document.getElementById('assetPreviewImage').complete&&document.getElementById('assetPreviewImage').naturalWidth>0);
  await close('assetPreviewDialog');
  if(await page.evaluate(()=>Boolean(globalThis.desktopBridge)))await refRows().filter({hasText:'unterlagen.pdf'}).locator('[data-file-action="open"]').click();
  const savedImage=await save(page,refRows().first().locator('[data-file-action="save"]'),'beleg-kopie.png');assert.deepEqual(savedImage,fixtures.image);
  await refRows().first().locator('[data-file-action="remove"]').click();assert.equal(await refRows().count(),1);
  await page.locator('#undoMajorChange').click();assert.equal(await refRows().count(),2);
  await upload('attachmentFileInput','kaputt.pdf',Buffer.from('%PDF- kaputt'));
  await page.waitForFunction(()=>/konnte nicht gelesen/.test(document.getElementById('documentExtrasStatus').textContent));assert.equal(await refRows().count(),2);
  await page.locator('#letterheadFooter').fill('Mara Weber · Berlin\nKontakt: mara@example.invalid');
  await page.locator('#letterheadOptions').evaluate(el=>{el.open=false;});await page.locator('#signatureOptions').evaluate(el=>{el.open=false;});
  await page.locator('.step-inspector').evaluate(el=>{el.scrollTop=0;});
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge))){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:path.join(directory,'oberflaeche.png')});}
  await page.locator('[data-step="export"]').click();
  const combined=await save(page,page.locator('#savePdf'),'brief-mit-anlagen.pdf');let pdf=await PDFDocument.load(combined);assert.equal(pdf.getPageCount(),4);assert.equal(pdf.getPage(2).getSize().width,420);assert.equal(pdf.getPage(3).getRotation().angle,90);
  if(await page.evaluate(()=>Boolean(globalThis.desktopBridge))){await page.locator('#printLetter').click();await page.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Fertige PDF geöffnet.'));}
  await page.locator('#includeAttachmentFiles').uncheck();
  const plain=await save(page,page.locator('#savePdf'),'brief-ohne-anlagen.pdf');assert.equal((await PDFDocument.load(plain)).getPageCount(),1);
  const word=await save(page,page.locator('#saveWord'),'brief.docx'),entries=unzipStored(word);assert.ok(entries.has('word/header1.xml'));assert.ok(entries.has('word/footer1.xml'));assert.equal([...entries.keys()].filter(name=>name.startsWith('word/media/')).length,2);
  await page.locator('#includeAttachmentFiles').check();
  await page.locator('#printOptions').evaluate(el=>{el.open=true;});const formASelector=page.locator('[data-layout-choice="formA"]');await formASelector.click();
  const formA=await save(page,page.locator('#savePdf'),'brief-form-a.pdf');assert.equal((await PDFDocument.load(formA)).getPageCount(),4);await page.locator('[data-layout-choice="formB"]').click();
  await file();const projectFile=JSON.parse((await save(page,page.locator('#saveProject'),'brief.dinbrief.json')).toString());assert.equal(projectFile.schemaVersion,3);assert.equal(projectFile.assets.length,4);await close('fileDialog');
  await page.locator('#openLibrary').click();await openLibraryBackup(page);const archive=JSON.parse((await save(page,page.locator('#exportWorkspace'),'sicherung.json')).toString());
  assert.equal(archive.schemaVersion,4);assert.equal(archive.letterheads.length,1);assert.equal(archive.assets.length,4);assert.ok(archive.documents.some(item=>item.revisions.some(version=>version.letter.attachmentFiles?.length===1)));
  const broken=structuredClone(archive);broken.assets[0].data=broken.assets[1].data;
  await upload('importWorkspace','kaputte-sicherung.json',Buffer.from(JSON.stringify(broken)));
  await page.waitForFunction(()=>/Einlesen fehlgeschlagen/.test(document.getElementById('status').textContent));assert.equal(await page.locator('.document-row').count(),1);
  await upload('importWorkspace','sicherung.json',Buffer.from(JSON.stringify(archive)));await page.locator('#confirmAccept').click();await page.waitForFunction(()=>document.querySelectorAll('.document-row').length===2);
  await page.locator('.document-open').filter({hasText:'Anlagen und Briefkopf'}).first().click();
  await page.reload();await page.locator('#libraryPage').waitFor();await leaveLibrary(page);await page.locator('[data-step="letter"]').click();
  await page.waitForFunction(()=>document.getElementById('previewLogo').naturalWidth>0);
  assert.equal(await page.locator('#letterheadTitle').inputValue(),'Mara Weber');assert.equal(await refRows().count(),2);
  await page.locator('[data-step="export"]').click();
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge))){
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));await context.setOffline(true);await page.reload();await page.locator('#libraryPage').waitFor();await leaveLibrary(page);await page.locator('[data-step="export"]').click();
    const offline=await save(page,page.locator('#savePdf'),'offline.pdf');assert.equal((await PDFDocument.load(offline)).getPageCount(),4);await save(page,page.locator('#saveWord'),'offline.docx');await context.setOffline(false);
  }
  await page.evaluate(()=>globalThis.studioFlush());assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  return {attachments:'passed',reorder:'passed',openAndSave:'passed',letterhead:'passed',signature:'passed',pdfMerge:'passed',wordImages:'passed',backup:'passed',corruptImport:'rejected',reload:'passed',externalRequests:external.length,errors};
}
async function portableImport(page,context,save,directory,kind='workspace') {
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await startBlank(page);
  if(kind==='workspace'){
    await page.locator('#openLibrary').click();await page.locator('#importWorkspace').setInputFiles(path.join(directory,'sicherung.json'));await page.locator('#confirmAccept').click();
    await page.waitForFunction(()=>document.querySelectorAll('.document-row').length===1);await page.locator('.document-open').filter({hasText:'Anlagen und Briefkopf'}).first().click();
  }else{
    await page.locator('[data-open-dialog="fileDialog"]').click();await page.locator('#loadProject').setInputFiles(path.join(directory,'brief.dinbrief.json'));await page.waitForFunction(()=>document.getElementById('subject').value==='Bitte um Bearbeitung');await page.locator('#fileDialog [data-close-dialog]').click();
  }
  await page.waitForFunction(()=>document.getElementById('previewLogo').complete&&document.getElementById('previewLogo').naturalWidth>0);
  assert.equal(await page.locator('.attachment-file-row').count(),2);assert.equal(await page.locator('#letterheadTitle').inputValue(),'Mara Weber');
  if(kind==='workspace')assert.equal(await page.locator('#letterheadTemplate option').count(),2);
  await page.locator('[data-step="export"]').click();
  const bytes=await save(page,page.locator('#savePdf'),`uebernahme-${kind}.pdf`);assert.equal((await PDFDocument.load(bytes)).getPageCount(),4);
  assert.deepEqual(errors,[]);
}

async function main(){
  const packaged=process.argv.includes('--packaged'),native=packaged||process.argv.includes('--native');
  await fs.mkdir(path.join(project,'tmp/assets'),{recursive:true});const directory=await fs.mkdtemp(path.join(project,'tmp/assets/',native?'windows-':'browser-'));let result;
  if(native){
    const options={executablePath:path.join(project,packaged?'release/win-unpacked/DIN-Brief Studio.exe':'node_modules/electron/dist/electron.exe'),args:packaged?[]:[project],env:{...process.env,DIN_BRIEF_TEST_PROFILE:directory}};
    const configure=async(app,profile)=>{
      await app.evaluate(({BrowserWindow,shell,app},profile)=>{app.setPath('temp',profile);BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false);globalThis.assetAuditPaths=[];shell.openPath=async filename=>{globalThis.assetAuditPaths.push(filename);return '';};},profile);
    };
    const saver=app=>async(page,button,name)=>{
      const filename=path.join(directory,name);await app.evaluate(({dialog},filename)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:filename});},filename);
      await page.evaluate(()=>{document.getElementById('status').textContent='Datei wird geprüft …';});await button.click();await page.waitForFunction(()=>/^(PDF-Datei|Word-Datei|Briefdatei|Vollständige Sicherung|Anlagendatei) gespeichert$/.test(document.getElementById('status').textContent));return fs.readFile(filename);
    };
    const app=await _electron.launch(options);
    try{
      await configure(app,directory);const page=await app.firstWindow();result=await workflow(page,page.context(),saver(app),directory);
      const opened=await app.evaluate(()=>globalThis.assetAuditPaths);assert.equal(opened.length,2);assert.equal((await PDFDocument.load(await fs.readFile(opened[0]))).getPageCount(),2);assert.equal((await PDFDocument.load(await fs.readFile(opened[1]))).getPageCount(),4);result.printPdf='passed';
    }finally{await app.close();}
    const restarted=await _electron.launch(options);
    try{
      await configure(restarted,directory);const page=await restarted.firstWindow();await page.locator('#libraryPage').waitFor();await leaveLibrary(page);await page.waitForFunction(()=>document.getElementById('letterheadTitle').value==='Mara Weber');await page.waitForFunction(()=>document.getElementById('previewLogo').naturalWidth>0);assert.equal(await page.locator('.attachment-file-row').count(),2);await page.locator('[data-step="export"]').click();const bytes=await saver(restarted)(page,page.locator('#savePdf'),'nach-neustart.pdf');assert.equal((await PDFDocument.load(bytes)).getPageCount(),4);result.restart='passed';
    }finally{await restarted.close();}
    const destination=await fs.mkdtemp(path.join(project,'tmp/assets/portable-'));
    const imported=await _electron.launch({...options,env:{...options.env,DIN_BRIEF_TEST_PROFILE:destination}});
    try{await configure(imported,destination);const page=await imported.firstWindow();await portableImport(page,page.context(),saver(imported),directory);result.portableWorkspace='passed';}
    finally{await imported.close();}
  }else{
    const browser=await chromium.launch({channel:'msedge',headless:true});
    const saver=async(page,button,name)=>{const pending=page.waitForEvent('download');await button.click();const download=await pending,bytes=await fs.readFile(await download.path());await fs.writeFile(path.join(directory,name),bytes);return bytes;};
    try{
      const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),page=await context.newPage();await page.goto(process.env.STUDIO_PREVIEW_URL||'http://127.0.0.1:4173');result=await workflow(page,context,saver,directory);await context.close();
      for(const kind of ['workspace','project']){const target=await browser.newContext({viewport:{width:1440,height:1000}}),targetPage=await target.newPage();await targetPage.goto(process.env.STUDIO_PREVIEW_URL||'http://127.0.0.1:4173');await portableImport(targetPage,target,saver,directory,kind);await target.close();}
      result.portableWorkspace='passed';result.portableProject='passed';
    }finally{await browser.close();}
  }
  await fs.writeFile(path.join(directory,'pruefung.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({native,packaged,directory,...result}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
