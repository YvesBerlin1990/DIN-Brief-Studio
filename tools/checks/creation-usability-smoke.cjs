const {chromium,_electron}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {PDFDocument}=require('pdf-lib');
const project=path.resolve(__dirname, '../..');
async function run(page,save,{browser=false}={}){
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.locator('#libraryPage').waitFor();await page.locator('#newDocument').click();
  assert.equal(await page.locator('#openBriefDetails').isVisible(),true);
  assert.equal(await page.locator('#previewNotices').isVisible(),false);
  await page.locator('#toggleInspector').click();assert.equal(await page.locator('#letterForm').isVisible(),false);
  await page.locator('[data-step="letter"]').click();assert.equal(await page.locator('#letterForm').isVisible(),false);assert.equal(await page.locator('.ProseMirror').count(),1);assert.equal(await page.locator('#bodyEditor').count(),0);
  assert.match(await page.locator('#toggleInspector').textContent(),/Seitenleiste einblenden/);
  await page.locator('#continueToFinish').click();assert.equal(await page.locator('#stepExport').isVisible(),true);
  assert.match(await page.locator('#reviewSummary').textContent(),/^3 Punkte vor der Ausgabe/);
  assert.equal(await page.locator('#reviewDetails').evaluate(el=>el.open),false);
  assert.equal(await page.locator('#reviewIssues [data-review-key="envelope"]').count(),0);
  assert.equal(await page.locator('#savePdf').isEnabled(),false);
  assert.equal(await page.locator('#includeAttachmentFilesField').isVisible(),false);
  await page.locator('[data-review-key="recipient"]').click();assert.equal(await page.locator('#recipient').evaluate(el=>el===document.activeElement),true);
  await page.locator('#recipient').fill('Nordlicht Service GmbH\nHafenstraße 12\n20457 Hamburg');await page.locator('#addressContinue').click();
  await page.locator('#senderAddressName').fill('Mara Weber');
  await page.locator('[data-step="export"]').click();await page.locator('[data-review-key="senderAddress"]').click();
  assert.equal(await page.locator('#senderStreet').evaluate(el=>el===document.activeElement),true);await page.locator('#senderStreet').fill('Brunnenstraße 18');
  await page.locator('[data-step="export"]').click();await page.locator('[data-review-key="senderAddress"]').click();
  assert.equal(await page.locator('#senderCity').evaluate(el=>el===document.activeElement),true);await page.locator('#senderCity').fill('10119 Berlin');
  await page.locator('#recipientPlausibility').waitFor({state:'hidden'});
  await page.locator('#openBriefDetails').click();await page.locator('#place').fill('Hamburg');await page.locator('#customerId').fill('Wird verworfen');await page.locator('#cancelDetails').click();
  await page.locator('#openBriefDetails').click();assert.equal(await page.locator('#customerId').inputValue(),'');await page.locator('#place').fill('Berlin');await page.locator('#customerId').fill('KD-2026');await page.locator('#date').fill('');await page.locator('#saveDetails').click();
  await page.locator('#addressContinue').click();assert.equal(await page.locator('#writingTools').isVisible(),true);
  await page.locator('#previewSubject').fill('Bitte um Rückmeldung');assert.equal(await page.locator('#senderName').inputValue(),'Mara Weber');
  await page.locator('#continueToFinish').click();await page.locator('[data-review-key="salutation"]').click();assert.equal(await page.locator('#previewSalutation').evaluate(el=>el===document.activeElement),true);await page.locator('#previewSalutation').fill('Sehr geehrte Damen und Herren,');
  await page.locator('#continueToFinish').click();await page.locator('[data-review-key="closing"]').click();await page.locator('#previewClosing').fill('Mit freundlichen Grüßen');
  await page.locator('#continueToFinish').click();await page.locator('[data-review-key="bodyText"]').click();assert.equal(await page.locator('#bodyEditorField').evaluate(el=>el===document.activeElement),true);await page.locator('#bodyEditorField').fill('Bitte ergänzen Sie die Angaben zu [VERTRAG].');
  await page.locator('#continueToFinish').click();await page.locator('[data-review-key="placeholders"]').click();assert.equal(await page.locator('#bodyEditorField').evaluate(el=>el===document.activeElement),true);await page.locator('#bodyEditorField').fill('Bitte bestätigen Sie mir den Eingang meiner Unterlagen.');
  await page.locator('#continueToFinish').click();await page.locator('[data-review-key="date"]').click();assert.equal(await page.locator('#detailsDialog').evaluate(el=>el.open),true);assert.equal(await page.locator('#date').evaluate(el=>el===document.activeElement),true);await page.locator('#date').fill('2026-11-09');await page.locator('#saveDetails').click();
  await page.locator('[data-step="letter"]').click();await page.locator('#toggleInspector').click();await page.locator('#attachmentOptions').evaluate(el=>{el.open=true;});await page.locator('#editAttachmentList').click();assert.equal(await page.locator('#attachments').evaluate(el=>el===document.activeElement),true);await page.locator('#attachments').fill('Kopie der Unterlagen');await page.locator('#saveDetails').click();
  assert.match(await page.locator('#signatureOptions summary').textContent(),/Unterschrift als Bild/);
  await page.locator('#continueToFinish').click();await page.locator('#printOptions summary').click();await page.locator('label:has(#showMarks)').click();await page.locator('label:has(#showPunch)').click();await page.locator('#printOptions summary').click();
  assert.equal(await page.locator('#reviewIssues').isVisible(),false);assert.equal(await page.locator('#reviewScore').textContent(),'Bereit zur Ausgabe');assert.equal(await page.locator('#savePdf').isEnabled(),true);
  await page.locator('#reviewDetails summary').click();assert.equal(await page.locator('#reviewDetails').evaluate(el=>el.open),true);assert.match(await page.locator('#reviewChecklist').textContent(),/Faltmarken deaktiviert/);await page.locator('#reviewDetails summary').click();
  await page.locator('#documentTitle').fill('Rückmeldung zu meinen Unterlagen');
  const pdf=await save(page,page.locator('#savePdf'),'fertiger-brief.pdf');assert.equal((await PDFDocument.load(pdf)).getTitle(),'Bitte um Rückmeldung');
  await page.locator('[data-go-step="letter"]').click();assert.match(await page.locator('#bodyEditorField').innerText(),/Eingang meiner Unterlagen/);
  await page.locator('[data-go-step="addresses"]').click();await page.locator('#openBriefDetails').click();assert.equal(await page.locator('#customerId').inputValue(),'KD-2026');assert.equal(await page.locator('#attachments').inputValue(),'Kopie der Unterlagen');await page.locator('#cancelDetails').click();
  await page.evaluate(()=>globalThis.studioFlush());await page.reload();await page.locator('.document-open').first().click();assert.match(await page.locator('#bodyEditorField').innerText(),/Eingang meiner Unterlagen/);
  await page.locator('#continueToFinish').click();assert.equal(await page.locator('#showMarks').isChecked(),false);assert.equal(await page.locator('#reviewIssues').isVisible(),false);
  if(browser){await page.locator('[data-step="letter"]').click();if(await page.locator('#letterForm').isVisible())await page.locator('#toggleInspector').click();await page.locator('#bodyEditorField').focus();await page.evaluate(()=>document.activeElement?.blur());await page.screenshot({path:path.join(project,'tmp/creation/Schreibleiste.png'),animations:'disabled'});}
  assert.deepEqual(errors,[]);return {navigation:'passed',hiddenFieldsRecovery:'passed',contextualHints:'passed',reviewActions:'passed',detailsSaveAndCancel:'passed',attachmentList:'passed',optionalPrintMarks:'passed',pdfBytes:pdf.length,reload:'passed',errors};
}
async function main(){const packaged=process.argv.includes('--packaged');let result;
  if(packaged){const parent=path.join(project,'tmp/creation');await fs.mkdir(parent,{recursive:true});const directory=await fs.mkdtemp(path.join(parent,'windows-'));const app=await _electron.launch({executablePath:path.join(project,'release/win-unpacked/DIN-Brief Studio.exe'),env:{...process.env,DIN_BRIEF_TEST_PROFILE:directory}});try{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));const page=await app.firstWindow();result=await run(page,async(page,button,name)=>{const target=path.join(directory,name);await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},target);await button.click();await page.waitForFunction(()=>document.getElementById('savePdf').getAttribute('aria-busy')==='false');return fs.readFile(target);});}finally{await app.close();}}
  else{const app=await chromium.launch({channel:'msedge',headless:true});try{const page=await app.newPage({viewport:{width:1440,height:980}});await page.goto('http://127.0.0.1:4173');result=await run(page,async(page,button)=>{const pending=page.waitForEvent('download');await button.click();return fs.readFile(await(await pending).path());},{browser:true});}finally{await app.close();}}
  console.log(JSON.stringify({packaged,...result}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
