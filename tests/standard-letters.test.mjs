import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PDFDocument,PDFArray,decodePDFRawStream} from 'pdf-lib';
import {FORM_LAYOUTS,fitAddressBlock,fitInformationBlock,fitSingleLine,normalizeVerticalSpacing} from '../src/renderer/scripts/letter/letter-layout.js';
import {letterInformationRows} from '../src/renderer/scripts/letter/address-tools.js';
import {wrapStyledRuns,bodyDocumentText} from '../src/renderer/scripts/letter/letter-text.js';
import {createPdfArtifact} from '../src/renderer/scripts/export/pdf-export.js';
import {documentXml} from '../src/renderer/scripts/export/docx-export.js';
import {templates} from '../src/renderer/scripts/letter/letter-templates.js';

const fontBytes={regular:await readFile('src/renderer/assets/fonts/source-sans-3-400.ttf'),semibold:await readFile('src/renderer/assets/fonts/source-sans-3-600.ttf')};
const letter={layoutMode:'formB',senderName:'Lena Winter',senderStreet:'Ahornweg 12',senderCity:'12345 Musterstadt',senderWindowMode:'auto',recipient:'Anna Bergmann\nLindenstraße 7\n12345 Musterstadt',date:'2026-11-09',subject:'Bitte um Rückmeldung',salutation:'Guten Tag Frau Bergmann,',bodyText:'Bitte senden Sie mir die Unterlagen.',closing:'Mit freundlichen Grüßen',bodyFont:'sans',bodyFontSize:12,showMarks:false,showPunch:false};

test('Form A shifts the complete first-page layout up by 18 mm',async()=>{
 for(const key of ['dateTopMm','infoTopMm','contentTopMm','addressTopMm','senderTopMm'])assert.ok(Math.abs(FORM_LAYOUTS.formB[key]-FORM_LAYOUTS.formA[key]-18)<0.00001,key);
 for(const [layoutMode,top] of [['formA',80.46],['formB',98.46]]){
  const artifact=await createPdfArtifact({...letter,layoutMode},{fontBytes});
  assert.equal(artifact.diagnostics.commands.find(command=>command.kind==='subject').topMm,top);
  const pdf=await PDFDocument.load(artifact.bytes);for(const page of pdf.getPages()){const size=page.getSize();assert.ok(Math.abs(size.width*25.4/72-210)<0.001);assert.ok(Math.abs(size.height*25.4/72-297)<0.001);}
 }
});

test('old Form A defaults are updated while custom spacing is retained',()=>{
 const legacy={dateSubject:10,subjectSalutation:8,salutationBody:4.2,bodyClosing:11.2,closingSignature:22};
 assert.equal(normalizeVerticalSpacing(legacy,'formA').dateSubject,8.46);assert.equal(legacy.dateSubject,10);
 const custom={...legacy,bodyClosing:14};assert.deepEqual(normalizeVerticalSpacing(custom,'formA'),custom);
});

test('the return address has no underline in PDF or Word and retains 8 pt',async()=>{
 const artifact=await createPdfArtifact(letter,{fontBytes});const sender=artifact.diagnostics.commands.find(command=>command.kind==='sender');assert.equal(sender.fontSizePt,8);
 const pdf=await PDFDocument.load(artifact.bytes),page=pdf.getPage(0),contents=page.node.Contents();
 const streams=contents instanceof PDFArray?contents.asArray().map(ref=>pdf.context.lookup(ref)):[contents];
 const operators=streams.map(stream=>Buffer.from(decodePDFRawStream(stream).decode()).toString()).join('\n');
 assert.doesNotMatch(operators,/^[\d.]+ [\d.]+ m$/m,'A letter without print marks should contain no sender underline path');
 const senderFrame=[...documentXml(letter).matchAll(/<w:p>[\s\S]*?<\/w:p>/g)].map(match=>match[0]).find(text=>text.includes('Ahornweg 12 ·'));
 assert.ok(senderFrame);assert.doesNotMatch(senderFrame,/<w:u\b/);
 assert.equal(fitSingleLine('W'.repeat(100)).fontSizePt,8);assert.equal(fitSingleLine('W'.repeat(100)).fits,false);
});

test('the standard address has at most six lines and omits empty postal lines',async()=>{
 const six=['Stiftung Beispiel','Frau Lena Winter','Abteilung Alltag','Haus 2','Lindenstraße 7','12345 Musterstadt'].join('\n');
 assert.equal(fitAddressBlock(six).fits,true);const seven='Persönlich\n'+six;
 const fit=fitAddressBlock(seven);assert.equal(fit.fits,false);assert.ok(fit.usedHeightMm<27.3);
 assert.deepEqual(fitAddressBlock('Anna Bergmann\n\nLindenstraße 7\n \n12345 Musterstadt').lines,letter.recipient.split('\n'));
 await assert.rejects(createPdfArtifact({...letter,recipient:seven},{fontBytes}),error=>error.code==='recipient-overflow');
 assert.throws(()=>documentXml({...letter,recipient:seven}),/Empfängeranschrift/);
});

test('contact and reference information never shrinks below 8 pt or overlaps the date',async()=>{
 const rows=letterInformationRows({...letter,layoutMode:'formB',senderContact:Array.from({length:10},(_,index)=>`Kontakt ${index+1}`).join('\n')});
 for(const form of ['formA','formB']){const fit=fitInformationBlock(rows,form);assert.equal(fit.fontSizePt,8);assert.equal(fit.fits,false);assert.equal(fit.heightMm,33);}
 const state={...letter,senderContact:rows.map(row=>row.text).join('\n')};
 await assert.rejects(createPdfArtifact(state,{fontBytes}),error=>error.code==='info-overflow');assert.throws(()=>documentXml(state),/Kontakt- oder Bezugsangaben/);
 const good=fitInformationBlock(rows.slice(0,9),'formB');assert.equal(good.fits,true);assert.ok(good.topMm+good.usedHeightMm<FORM_LAYOUTS.formB.dateTopMm);
});

test('protected spaces keep a short amount or reference together at a line boundary',()=>{
 for(const space of ['\u00a0','\u202f']){
  const text=`abc 12${space}€`,lines=wrapStyledRuns([{text}],7,12,word=>Array.from(word).length).map(line=>line.map(run=>run.text).join(''));
  assert.deepEqual(lines,['abc',`12${space}€`]);
 }
});

test('all private templates produce A4 letters in both supported forms',async()=>{
 for(const [id,template] of Object.entries(templates))for(const layoutMode of ['formA','formB']){
  const state={...letter,...template,layoutMode};
  const artifact=await createPdfArtifact(state,{fontBytes});assert.ok(artifact.diagnostics.letterPageCount>=1,id);
  for(const command of artifact.pagination.commands){assert.ok(command.bottomMm<=277.001,`${id}: ${command.kind}`);assert.ok(command.topMm>=(command.pageIndex?25:0),id);}
  const pdf=await PDFDocument.load(artifact.bytes);for(const page of pdf.getPages()){const size=page.getSize();assert.ok(Math.abs(size.width-210*72/25.4)<0.000001);assert.ok(Math.abs(size.height-297*72/25.4)<0.000001);}
 }
});
