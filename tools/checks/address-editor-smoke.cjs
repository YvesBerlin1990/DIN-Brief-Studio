const {chromium,_electron}=require('playwright-core');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {startBlank}=require('./navigation-test-helpers.cjs');
const root=path.resolve(__dirname, '../..');
// Prüft die Adresseingabe des aktuellen Schreibbereichs: Empfänger/Absender-Reiter, Eingabehilfe
// (Adressbaukasten) mit Abbrechen, Prüfung und Rückgängig, eigene Absenderzeile, Bezüge und Neuladen.
// Das frühere Adressbuch und die Schnellauswahl gibt es bewusst nicht mehr.
async function workflow(page){
  page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const close=id=>page.locator('#'+id+' [data-close-dialog]').first().click();
  await page.locator('#libraryPage').waitFor();await startBlank(page);
  assert.equal(await page.locator('#addressRecipientPane').isVisible(),true);
  assert.equal(await page.locator('#senderStreet').isVisible(),false);
  assert.equal(await page.locator('#quickRecipientField').isVisible(),false);
  assert.equal(await page.locator('#openAddressBook').count(),0);
  await page.locator('#addressRecipientTab').focus();await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#addressSenderTab').evaluate(el=>document.activeElement===el&&el.getAttribute('aria-selected')==='true'&&el.tabIndex===0),true);
  await page.keyboard.press('Home');assert.equal(await page.locator('#recipient').isVisible(),true);
  const address='Versicherung AG\nKundenservice\nFrau Müller\nHafenstraße 12\n20457 Hamburg';
  await page.locator('#recipient').fill(address);
  await page.locator('#openAddressBuilder').click();
  assert.equal(await page.locator('#addressBuilderAddition').inputValue(),'Kundenservice\nFrau Müller');
  assert.equal(await page.locator('#addressBuilderPreview').textContent(),address);
  await page.locator('#addressBuilderName').fill('Nicht übernehmen');await close('addressBuilderDialog');
  assert.equal(await page.locator('#recipient').inputValue(),address);
  await page.locator('#openAddressBuilder').click();assert.equal(await page.locator('#addressBuilderName').inputValue(),'Versicherung AG');
  await page.locator('#addressBuilderName').fill('Auch nicht übernehmen');await page.keyboard.press('Escape');assert.equal(await page.locator('#recipient').inputValue(),address);
  await page.locator('#openAddressBuilder').click();await page.locator('#addressBuilderPostal').fill('123');await page.locator('#applyBuiltAddress').click();
  assert.match(await page.locator('#addressBuilderError').textContent(),/fünfstellige/);assert.equal(await page.locator('#recipient').inputValue(),address);
  await page.locator('#addressBuilderPostal').fill('53225');await page.locator('#addressBuilderCity').fill('Bonn');await page.locator('#addressBuilderCity').press('Enter');
  assert.equal(await page.locator('#addressBuilderDialog').evaluate(el=>el.open),false);
  assert.equal(await page.locator('#recipient').inputValue(),address.replace('20457 Hamburg','53225 Bonn'));
  await page.locator('#undoMajorChange').click();assert.equal(await page.locator('#recipient').inputValue(),address);
  await page.locator('#recipient').fill('Sonderzustellung\nHaus B, Zimmer 7');await page.locator('#openAddressBuilder').click();
  assert.equal(await page.locator('#addressBuilderName').inputValue(),'');assert.match(await page.locator('#addressBuilder .panel-intro').textContent(),/nicht sicher aufteilen/);await close('addressBuilderDialog');
  assert.equal(await page.locator('#recipient').inputValue(),'Sonderzustellung\nHaus B, Zimmer 7');await page.locator('#recipient').fill(address);
  await page.locator('#addressContinue').click();assert.equal(await page.locator('#senderAddressName').evaluate(el=>document.activeElement===el),true);
  await page.locator('#senderAddressName').fill('Mara Weber');await page.locator('#senderStreet').fill('Brunnenstraße 18');await page.locator('#senderCity').fill('10119 Berlin');
  assert.equal(await page.locator('#senderWindowLine').inputValue(),'Mara Weber · Brunnenstraße 18 · 10119 Berlin');
  await page.locator('#senderWindowOptions summary').click();await page.locator('#senderWindowLine').fill('Eigener Absender');await page.locator('#senderStreet').fill('Postfach 123');
  assert.equal(await page.locator('#senderWindowLine').inputValue(),'Eigener Absender');assert.equal(await page.locator('#senderWindowModeLabel').textContent(),'Eigener Text');
  await page.locator('#openBriefDetails').click();await page.locator('#customerId').fill('KD-123');await page.locator('#contractId').fill('VT-42');await page.locator('#saveDetails').click();
  await page.locator('#addressContinue').click();assert.equal(await page.locator('#writingTools').isVisible(),true);
  await page.locator('[data-step="addresses"]').click();await page.locator('#openBriefDetails').click();assert.equal(await page.locator('#customerId').inputValue(),'KD-123');assert.equal(await page.locator('#contractId').inputValue(),'VT-42');await page.locator('#cancelDetails').click();
  await page.locator('#addressSenderTab').click();await page.locator('#senderWindowOptions').evaluate(el=>{el.open=true;});await page.locator('#senderWindowAutomatic').check();assert.match(await page.locator('#senderWindowLine').inputValue(),/Postfach 123/);
  await page.evaluate(()=>globalThis.studioFlush());await page.reload();await page.locator('#libraryPage').waitFor();
  await page.locator('#resumeActiveDocument').click();await page.locator('[data-step="addresses"]').click();await page.locator('#addressRecipientTab').click();
  assert.equal(await page.locator('#recipient').inputValue(),address);assert.equal(await page.locator('#senderWindowAutomatic').isChecked(),true);
  assert.deepEqual(errors,[]);
  return {tabsAndKeyboard:'passed',helperPrefill:'passed',cancelAndEscape:'passed',validationAndEnter:'passed',undo:'passed',freeFormPreserved:'passed',customSender:'passed',references:'passed',continueAndFocus:'passed',reload:'passed',errors};
}
async function main(){
  const packaged=process.argv.includes('--packaged');let result;
  if(packaged){
    await fs.mkdir(path.join(root,'tmp'),{recursive:true});
    const directory=await fs.mkdtemp(path.join(root,'tmp/address-editor-'));
    const app=await _electron.launch({executablePath:path.join(root,'release/win-unpacked/DIN-Brief Studio.exe'),env:{...process.env,DIN_BRIEF_TEST_PROFILE:directory}});
    try{result=await workflow(await app.firstWindow());}finally{await app.close();}
  }else{
    const browser=await chromium.launch({channel:'msedge',headless:true});
    try{const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto('http://127.0.0.1:4173');result=await workflow(page);}finally{await browser.close();}
  }
  console.log(JSON.stringify({packaged,...result}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
