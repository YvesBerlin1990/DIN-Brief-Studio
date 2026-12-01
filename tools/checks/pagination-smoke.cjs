const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,_electron}=require('playwright-core'),{PDFDocument}=require('pdf-lib');
const project=path.resolve(__dirname, '../..'),work=path.resolve(project,'tmp/pagination');
const {selectText}=require('./text-tools-smoke.cjs');
const letter=require('../../tests/fixtures/pagination-long-letter.json');
async function run(page,save,native){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.locator('#libraryPage').waitFor();
 const load=async(value,title)=>{
  await page.locator('#importWorkspace').setInputFiles({name:'Seiten.dinbrief.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,letter:value,title}))});
  await page.locator('[data-step="letter"]').click();
  await page.waitForFunction(subject=>document.getElementById('subject').value===subject,value.subject);
  await page.waitForFunction(()=>document.getElementById('letterPage').dataset.pagination==='ready');
 };
 await load(letter,'Mehrseitiger Beispielbrief');await page.locator('#previewZoom').selectOption('1');
 assert.equal(await page.locator('.ProseMirror').count(),1);
 assert.equal(await page.locator('#letterPage').getAttribute('data-letter-pages'),'3');
 assert.equal(await page.locator('.preview-page-number').count(),3);assert.equal(await page.locator('.custom-footer:not([hidden])').count(),3);
 const geometry=await page.evaluate(async letter=>{
  const {createPdfArtifact}=await import('./scripts/export/pdf-export.js');const {pagination}=await createPdfArtifact(letter,{layoutOnly:true});
  const paper=document.getElementById('letterPage'),rect=paper.getBoundingClientRect(),px=rect.width/210,paras=document.querySelectorAll('#bodyEditorField p'),errors=[];
  for(const [index,block] of pagination.blocks.filter(b=>b.kind==='body').entries()){
   const walker=document.createTreeWalker(paras[index],NodeFilter.SHOW_TEXT),nodes=[];let node,offset=0;while(node=walker.nextNode()){nodes.push({node,offset});offset+=node.length;}
   for(const line of block.lines.filter(l=>l.text)){
    const part=nodes.find(n=>line.sourceFrom>=n.offset&&line.sourceFrom<n.offset+n.node.length);if(!part)throw Error('Textzeile fehlt');
    const range=document.createRange();range.setStart(part.node,line.sourceFrom-part.offset);range.setEnd(part.node,line.sourceFrom-part.offset+1);
    errors.push((range.getBoundingClientRect().top-rect.top)/px-(line.pageIndex*305+line.topMm));
   }
  }
  return {pages:pagination.pageCount,lines:errors.length,maxErrorMm:Math.max(...errors.map(Math.abs)),lineDriftMm:Math.max(...errors)-Math.min(...errors),compactedMm:pagination.compactedMm};
 },letter);
 assert.equal(geometry.pages,3);assert.ok(geometry.maxErrorMm<1.2);assert.ok(geometry.lineDriftMm<0.1);
 await page.locator('[data-step="export"]').click();
 const bytes=await save('Langer-Beispielbrief.pdf');assert.equal((await PDFDocument.load(bytes)).getPageCount(),3);
 await page.locator('[data-step="letter"]').click();
 await page.locator('#previewSignature').scrollIntoViewIfNeeded();await page.evaluate(()=>document.activeElement?.blur());
 const gap=await page.evaluate(()=>document.querySelector('.preview-tools').getBoundingClientRect().top-document.querySelector('.preview-area').getBoundingClientRect().top);assert.ok(Math.abs(gap)<1,`Lücke über Werkzeugleiste: ${gap}`);
 if(!native)await page.screenshot({path:path.join(work,'DIN-Brief-Studio-0.9.3-Seitenvorschau.png'),animations:'disabled'});
 // Exercise real typing after pagination is active, including a new list at the end.
 const oldCount=await page.locator('#bodyEditorField ul li').count();
 await page.locator('#bodyEditorField').focus();await page.keyboard.press('Control+End');await page.keyboard.press('Enter');
 await page.locator('[data-text-command="bullet"]').click();await page.keyboard.insertText('Zusätzlicher erster Punkt');await page.keyboard.press('Enter');await page.keyboard.insertText('Zusätzlicher zweiter Punkt');
 assert.equal(await page.locator('#bodyEditorField ul li').count(),oldCount+2);
 assert.match(await page.locator('#bodyText').inputValue(),/Zusätzlicher erster Punkt\n• Zusätzlicher zweiter Punkt/);
 const afterList=await page.locator('#bodyText').inputValue();
 await selectText(page,'bodyEditorField','zuverlässig');await page.keyboard.insertText('verlässlich');
 assert.match(await page.locator('#bodyText').inputValue(),/verlässlich/);await page.keyboard.press('Control+z');assert.equal(await page.locator('#bodyText').inputValue(),afterList);
 await page.evaluate(()=>globalThis.studioFlush());await page.reload();await page.locator('#libraryPage').waitFor();await page.locator('.document-open').first().click();await page.locator('[data-step="letter"]').click();
 await page.waitForFunction(()=>document.getElementById('letterPage').dataset.pagination==='ready');assert.equal(await page.locator('#bodyText').inputValue(),afterList);assert.equal(await page.locator('.ProseMirror').count(),1);
 // A changed document and font must never receive a stale long-letter layout.
 await page.locator('#bodyFont').selectOption('serif');
 const short={...letter,bodyFont:'sans',bodyFontSize:12,subject:'Kurzer Kontrollbrief',bodyText:'Bitte senden Sie mir die Unterlagen.',bodyDocument:undefined,letterhead:{enabled:false}};
 await load(short,'Kurzer Kontrollbrief');assert.equal(await page.locator('#letterPage').getAttribute('data-letter-pages'),'1');assert.equal(await page.locator('.preview-page-number').count(),0);
 assert.equal(await page.locator('#previewSubject').textContent(),short.subject);assert.deepEqual(errors,[]);
 return {native,...geometry,toolbarGapPx:gap,pdfPages:3,typingListsUndoReload:true,staleDocumentDiscarded:true,errors};
}
(async()=>{
 await fs.mkdir(work,{recursive:true});const native=process.argv.includes('--packaged');let result;
 if(native){const profile=await fs.mkdtemp(path.join(work,'windows-'));const app=await _electron.launch({executablePath:path.join(project,'release/win-unpacked/DIN-Brief Studio.exe'),env:{...process.env,DIN_BRIEF_TEST_PROFILE:profile}});
  try{const page=await app.firstWindow();result=await run(page,async name=>{const target=path.join(work,'Windows-'+name);await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},target);await page.locator('#savePdf').click();await page.waitForFunction(()=>document.getElementById('savePdf').getAttribute('aria-busy')==='false');return fs.readFile(target);},true);}finally{await app.close();}
 }else{const browser=await chromium.launch({channel:'msedge',headless:true});try{const page=await browser.newPage({viewport:{width:1440,height:1100}});await page.goto('http://127.0.0.1:4173');result=await run(page,async name=>{const pending=page.waitForEvent('download');await page.locator('#savePdf').click();const bytes=await fs.readFile(await(await pending).path());await fs.writeFile(path.join(work,name),bytes);return bytes;},false);}finally{await browser.close();}}
 await fs.writeFile(path.join(work,native?'windows-checks.json':'browser-checks.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1;});
