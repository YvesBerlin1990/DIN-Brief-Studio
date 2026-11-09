const {startBlank,leaveLibrary,openLibraryBackup}=require('./navigation-test-helpers.cjs');
const { chromium, _electron }=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const { PDFDocument }=require('pdf-lib');
const { sample }=require('./feature-audit.cjs');
const project=path.resolve(__dirname,'..');

async function selectText(page,id,text){
  await page.locator('#'+id).focus();
  await page.evaluate(({id,text})=>{
    const root=document.getElementById(id),walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
    let node,plain='';while((node=walker.nextNode())){nodes.push({node,start:plain.length});plain+=node.textContent;}
    const start=plain.indexOf(text);if(start<0)throw new Error('Text fehlt: '+text);
    const first=nodes.find(item=>start>=item.start&&start<item.start+item.node.length);
    const end=start+text.length,last=nodes.find(item=>end>item.start&&end<=item.start+item.node.length);
    const range=document.createRange();range.setStart(first.node,start-first.start);range.setEnd(last.node,end-last.start);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  },{id,text});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
}

async function workflow(page,context,save,directory){
  page.setDefaultTimeout(10000);
  const errors=[],external=[];
  page.on('pageerror',error=>errors.push(error.message));
  context.on('request',request=>{if(/^https?:/.test(request.url())&&!request.url().startsWith('http://127.0.0.1:'))external.push(request.url());});
  await page.locator('#libraryPage').waitFor();await startBlank(page);
  await page.locator('[data-open-dialog="fileDialog"]').click();
  await page.locator('#loadProject').setInputFiles({name:'alt.dinbrief.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,letter:sample}))});
  await page.waitForFunction(()=>document.getElementById('subject').value==='Bitte um Bearbeitung');
  await page.locator('#fileDialog [data-close-dialog]').click();
  await page.locator('[data-step="letter"]').click();
  assert.equal(await page.locator('.ProseMirror').count(),1);
  assert.equal(await page.locator('#bodyEditor').count(),0);
  assert.equal(await page.locator('#subject').isVisible(),false);
  assert.equal(await page.locator('#bodyEditorField').evaluate(el=>Boolean(el.closest('#letterPage'))),true);
  const originalSubject=await page.locator('#previewSubject').innerText();
  await page.locator('#previewSubject').focus();await page.keyboard.press('Control+End');await page.keyboard.insertText(' Zusatz');
  assert.equal(await page.locator('[data-text-command="bold"]').isDisabled(),true);
  await page.locator('[data-text-command="undo"]').click();assert.equal(await page.locator('#subject').inputValue(),originalSubject);
  await page.locator('[data-text-command="redo"]').click();assert.equal(await page.locator('#subject').inputValue(),originalSubject+' Zusatz');
  await page.locator('[data-text-command="undo"]').click();
  await page.locator('#documentTitle').fill('Textgestaltung-Test');
  await page.locator('#bodyEditorField').fill('Bitte prüfen Sie meinen Brief.');
  await selectText(page,'bodyEditorField','prüfen');await page.locator('[data-text-command="bold"]').click();
  assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');
  await selectText(page,'bodyEditorField','meinen Brief');await page.locator('[data-text-command="italic"]').click();
  assert.equal(await page.locator('#bodyEditorField em').textContent(),'meinen Brief');
  await page.locator('#bodyFont').selectOption('serif');await page.locator('#bodyFontSize').selectOption('14');
  await page.locator('[data-text-command="undo"]').click();assert.equal(await page.locator('#bodyFontSize').inputValue(),'11');
  await page.locator('[data-text-command="redo"]').click();assert.equal(await page.locator('#bodyFontSize').inputValue(),'14');
  await page.locator('#bodyEditorField').focus();await page.keyboard.press('Control+End');await page.keyboard.press('Enter');
  await page.locator('[data-text-command="bullet"]').click();await page.keyboard.insertText('Erster Punkt');await page.keyboard.press('Enter');await page.keyboard.insertText('Zweiter Punkt');
  assert.equal(await page.locator('#bodyEditorField ul li').count(),2,await page.locator('#bodyEditorField').innerHTML());
  await page.keyboard.press('Enter');await page.keyboard.press('Enter');
  assert.equal(await page.locator('#bodyEditorField ul li').count(),2,await page.locator('#bodyEditorField').innerHTML());
  await page.locator('[data-text-command="number"]').click();await page.keyboard.insertText('Nummerierter Punkt');
  assert.equal(await page.locator('#bodyEditorField ul li').count(),2);
  assert.equal(await page.locator('#bodyEditorField ol li').count(),1);
  await page.waitForTimeout(600);const original=await page.locator('#bodyText').inputValue();
  await page.keyboard.insertText(' Zusatz');await page.locator('[data-text-command="undo"]').click();
  assert.equal(await page.locator('#bodyText').inputValue(),original);
  await page.locator('[data-text-command="redo"]').click();assert.ok((await page.locator('#bodyText').inputValue()).endsWith('Zusatz'));
  await page.locator('[data-text-command="undo"]').click();
  await page.locator('#bodyEditorField').focus();await page.keyboard.press('Control+End');await page.keyboard.press('Enter');await page.keyboard.press('Enter');
  await page.keyboard.insertText('Rechtschreibfeler und YvesBriefname.');
  await page.locator('#checkSpelling').click();
  await page.waitForFunction(()=>document.getElementById('spellingWord').textContent==='Rechtschreibfeler');
  await page.locator('#spellingSuggestions button').filter({hasText:/^Rechtschreibfehler$/}).click();
  await page.waitForFunction(()=>document.getElementById('spellingWord').textContent==='YvesBriefname');
  await page.locator('#spellingRemember').click();
  await page.waitForFunction(()=>document.getElementById('spellingStatus').textContent==='Keine möglichen Rechtschreibfehler gefunden.');
  assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');
  assert.equal(await page.locator('#bodyEditorField em').textContent(),'meinen Brief');
  assert.ok((await page.locator('#bodyText').inputValue()).includes('Rechtschreibfehler und YvesBriefname.'));
  await page.locator('.personal-words').evaluate(el=>{el.open=true;});
  await page.locator('#personalWordsList button').click();
  await page.waitForFunction(()=>document.getElementById('spellingWord').textContent==='YvesBriefname'&&!document.getElementById('spellingCorrection').hidden);
  await page.locator('#spellingRemember').click();
  await page.waitForFunction(()=>document.getElementById('spellingStatus').textContent==='Keine möglichen Rechtschreibfehler gefunden.');
  await page.locator('#closeSpelling').click();
  await page.reload();await page.locator('#libraryPage').waitFor();await leaveLibrary(page);
  await page.locator('[data-step="letter"]').click();
  assert.equal(await page.locator('#bodyFont').inputValue(),'serif');assert.equal(await page.locator('#bodyFontSize').inputValue(),'14');
  assert.equal(await page.locator('#bodyEditorField ul li').count(),2);assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');
  await selectText(page,'bodyEditorField','Rechtschreibfehler');await page.keyboard.insertText('Rechtschreibkorrektur');
  await page.locator('[data-text-command="undo"]').click();
  assert.ok((await page.locator('#bodyText').inputValue()).includes('Rechtschreibfehler und YvesBriefname.'));
  await page.locator('[data-step="export"]').click();
  const pdf=await save(page,'savePdf','brief.pdf');assert.ok((await PDFDocument.load(pdf)).getPageCount()>=1);
  const word=await save(page,'saveWord','brief.docx');assert.equal(word.subarray(0,2).toString(),'PK');
  await page.locator('[data-open-dialog="fileDialog"]').click();
  const brief=JSON.parse((await save(page,'saveProject','brief.dinbrief.json')).toString());
  assert.equal(brief.letter.bodyFont,'serif');assert.equal(brief.letter.bodyFontSize,14);
  assert.ok(JSON.stringify(brief.letter.bodyDocument).includes('strong'));
  assert.ok(JSON.stringify(brief.letter.bodyDocument).includes('bullet_list'));
  await page.locator('#fileDialog [data-close-dialog]').click();
  await page.locator('#openLibrary').click();
  await openLibraryBackup(page);const beforeImport=await page.locator('.document-row').count();
  const archive=JSON.parse((await save(page,'exportWorkspace','sicherung.json')).toString());assert.deepEqual(archive.personalWords,['YvesBriefname']);
  await page.locator('#importWorkspace').setInputFiles({name:'sicherung.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(archive))});
  await page.locator('#confirmAccept').click();
  await page.waitForFunction(count=>document.querySelectorAll('.document-row').length===count*2,beforeImport);
  await page.locator('.document-open').filter({hasText:'Textgestaltung-Test'}).first().click();
  await page.locator('[data-step="letter"]').click();
  assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');
  assert.equal(await page.locator('#bodyFontSize').inputValue(),'14');
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge))){
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);await page.reload();await page.locator('#libraryPage').waitFor();await leaveLibrary(page);await page.locator('[data-step="letter"]').click();
    await page.locator('#checkSpelling').click();await page.waitForFunction(()=>document.getElementById('spellingStatus').textContent==='Keine möglichen Rechtschreibfehler gefunden.');
    await page.locator('#closeSpelling').click();await page.locator('[data-step="export"]').click();
    await save(page,'savePdf','offline.pdf');await save(page,'saveWord','offline.docx');await context.setOffline(false);
  }
  await page.locator('[data-step="letter"]').click();
  await page.locator('.step-inspector').evaluate(el=>{el.scrollTop=0;});
  if(!await page.evaluate(()=>Boolean(globalThis.desktopBridge)))await page.screenshot({path:path.join(directory,'oberflaeche.png'),timeout:30000});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  return {formatting:'passed',lists:'passed',undoRedo:'passed',spelling:'passed',personalDictionary:'passed',reload:'passed',backup:'passed',pdfBytes:pdf.length,wordBytes:word.length,externalRequests:external.length,errors};
}

async function main(){
  const packaged=process.argv.includes('--packaged'),native=packaged||process.argv.includes('--native');
  const directory=await fs.mkdtemp(path.join(await fs.mkdir(path.join(project,'tmp/text-tools'),{recursive:true}).then(()=>path.join(project,'tmp/text-tools')),native?'windows-':'browser-'));
  let result;
  if(native){
    const options={executablePath:path.join(project,packaged?'release/win-unpacked/DIN-Brief Studio.exe':'node_modules/electron/dist/electron.exe'),args:packaged?[]:[project],env:{...process.env,DIN_BRIEF_TEST_PROFILE:directory}};
    const electron=await _electron.launch(options);
    try{
      const page=await electron.firstWindow();
      await electron.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
      const save=async(page,id,name)=>{
        const filename=path.join(directory,name);await electron.evaluate(({dialog},filename)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:filename});},filename);
        await page.locator('#'+id).click();
        if(['savePdf','saveWord'].includes(id))await page.waitForFunction(id=>document.getElementById(id).getAttribute('aria-busy')==='false',id);
        for(let attempt=0;attempt<200;attempt++){
          try{const bytes=await fs.readFile(filename);if(name.endsWith('.json'))JSON.parse(bytes.toString());else if(!bytes.length)throw Error('Datei wird noch geschrieben.');return bytes;}catch{await new Promise(resolve=>setTimeout(resolve,50));}
        }
        throw Error('Die Ausgabedatei wurde nicht vollständig gespeichert.');
      };
      result=await workflow(page,page.context(),save,directory);
      const beforeMenu=await page.locator('#bodyText').inputValue();
      await selectText(page,'bodyEditorField','Rechtschreibfehler');await page.keyboard.insertText('Teständerung');
      await electron.evaluate(({Menu})=>Menu.getApplicationMenu().items[1].submenu.items.find(item=>item.label==='Rückgängig').click());
      await page.waitForFunction(text=>document.getElementById('bodyText').value===text,beforeMenu);
      result.windowsUndoMenu='passed';await page.evaluate(()=>globalThis.studioFlush());
    }finally{await electron.close();}
    const restarted=await _electron.launch(options);
    try{const page=await restarted.firstWindow();await page.waitForFunction(()=>document.getElementById('bodyFont').value==='serif');assert.equal(await page.locator('#bodyEditorField strong').textContent(),'prüfen');result.restart='passed';}finally{await restarted.close();}
  }else{
    const browser=await chromium.launch({channel:'msedge',headless:true});
    try{
      const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
      await page.goto(process.env.STUDIO_PREVIEW_URL||'http://127.0.0.1:4173');
      const save=async(page,id,name)=>{const pending=page.waitForEvent('download');await page.locator('#'+id).click();const file=await pending;const bytes=await fs.readFile(await file.path());await fs.writeFile(path.join(directory,name),bytes);return bytes;};
      result=await workflow(page,context,save,directory);
    }finally{await browser.close();}
  }
  await fs.writeFile(path.join(directory,'pruefung.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({native,packaged,directory,...result}));
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={selectText};
