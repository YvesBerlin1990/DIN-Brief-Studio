async function startBlank(page){if(await page.locator('#chooseManual').isVisible())await page.locator('#chooseManual').click();else await page.locator('#newDocument').click();}
async function leaveLibrary(page){if(await page.locator('#libraryPage').count()){if(await page.locator('#resumeActiveDocument').isVisible())await page.locator('#resumeActiveDocument').click();else await page.locator('#newDocument').click();}else await page.locator('#libraryDialog [data-close-dialog]').first().click();}
async function clickDocumentAction(locator){const details=locator.locator('xpath=ancestor::details[1]');if(await details.count()&&!await locator.isVisible())await details.locator('summary').click();await locator.click();}
async function openLibraryBackup(page){if(await page.locator('.library-backup-options').count())await page.locator('.library-backup-options').evaluate(el=>{el.open=true;});}
module.exports={startBlank,leaveLibrary,clickDocumentAction,openLibraryBackup};
