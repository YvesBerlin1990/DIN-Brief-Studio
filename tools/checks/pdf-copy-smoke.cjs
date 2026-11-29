const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,_electron}=require('playwright-core'),{PDFDocument}=require('pdf-lib');
const project=path.resolve(__dirname, '../..'),work=path.resolve(project,'tmp/pdf-copy');
const letter=require('../../tests/fixtures/pdf-copy-letter.json'),long=require('../../tests/fixtures/pagination-long-letter.json');
async function run(page,save,directory,native){
 const errors=[],records=[];page.on('pageerror',e=>errors.push(e.message));await page.locator('#libraryPage').waitFor();
 const load=async(value,title)=>{
  await page.locator('#importWorkspace').setInputFiles({name:'Brief.dinbrief.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,letter:value,title}))});
  await page.locator('[data-step="letter"]').click();await page.waitForFunction(subject=>document.getElementById('subject').value===subject,value.subject);
  await page.waitForFunction(()=>document.getElementById('letterPage').dataset.pagination==='ready');
 };
 await load(letter,'PDF-Text prüfen');
 for(const family of ['sans','serif']){
  await page.locator('#bodyFont').selectOption(family);await page.waitForFunction(()=>document.getElementById('letterPage').dataset.pagination==='ready');
  assert.equal(await page.locator('#bodyText').inputValue(),letter.bodyText);assert.equal(await page.locator('.ProseMirror').count(),1);
  assert.equal(await page.locator('#letterPage').getAttribute('data-letter-pages'),'1');
  await page.locator('[data-step="export"]').click();const bytes=await save(`Kopieren-${family}.pdf`);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(),1);records.push({family,pages:1,bytes:bytes.length});
  await page.locator('[data-step="letter"]').click();
 }
 await page.locator('#bodyFont').selectOption('sans');await page.waitForFunction(()=>document.getElementById('letterPage').dataset.pagination==='ready');
 await page.locator('#previewZoom').selectOption('0.85');await page.evaluate(()=>document.activeElement?.blur());
 if(!native)await page.screenshot({path:path.join(work,'DIN-Brief-Studio-0.9.4-PDF-Text.png'),animations:'disabled'});
 await page.evaluate(()=>globalThis.studioFlush());await page.reload();await page.locator('#libraryPage').waitFor();await page.locator('.document-open').first().click();await page.locator('[data-step="letter"]').click();
 assert.equal(await page.locator('#bodyText').inputValue(),letter.bodyText);assert.equal(await page.locator('#bodyFont').inputValue(),'sans');
 await load(long,'Langer Brief mit korrigierter PDF-Schrift');assert.equal(await page.locator('#letterPage').getAttribute('data-letter-pages'),'3');
 await page.locator('[data-step="export"]').click();const bytes=await save('Langer-Brief.pdf');assert.equal((await PDFDocument.load(bytes)).getPageCount(),3);
 assert.deepEqual(errors,[]);return {native,records,longPages:3,textAndFormattingPreserved:true,reload:true,errors};
}
(async()=>{
 const native=process.argv.includes('--packaged'),directory=path.join(work,native?'windows':'browser');await fs.mkdir(directory,{recursive:true});let result;
 if(native){const profile=await fs.mkdtemp(path.join(work,'windows-profile-'));const app=await _electron.launch({executablePath:path.join(project,'release/win-unpacked/DIN-Brief Studio.exe'),env:{...process.env,DIN_BRIEF_TEST_PROFILE:profile}});
  try{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));const page=await app.firstWindow();result=await run(page,async name=>{const file=path.join(directory,name);await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},file);await page.locator('#savePdf').click();await page.waitForFunction(()=>document.getElementById('savePdf').getAttribute('aria-busy')==='false');return fs.readFile(file);},directory,true);}finally{await app.close();}
 }else{const browser=await chromium.launch({channel:'msedge',headless:true});try{const page=await browser.newPage({viewport:{width:1440,height:1500}});await page.goto('http://127.0.0.1:4173');result=await run(page,async name=>{const pending=page.waitForEvent('download');await page.locator('#savePdf').click();const bytes=await fs.readFile(await(await pending).path());await fs.writeFile(path.join(directory,name),bytes);return bytes;},directory,false);}finally{await browser.close();}}
 await fs.writeFile(path.join(directory,'checks.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1;});
