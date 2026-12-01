import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import {PDFDocument,rgb} from 'pdf-lib';
import {createPdfArtifact} from '../src/renderer/scripts/export/pdf-export.js';
import {documentXml} from '../src/renderer/scripts/export/docx-export.js';
import {fitSingleLine,mmToPt} from '../src/renderer/scripts/letter/letter-layout.js';

const fontBytes={regular:await readFile(new URL('../src/renderer/assets/fonts/source-sans-3-400.ttf',import.meta.url)),semibold:await readFile(new URL('../src/renderer/assets/fonts/source-sans-3-600.ttf',import.meta.url))};
const letter={senderName:'Lena Winter',senderWindowMode:'manual',senderWindowLine:'Lena Winter · Ahornweg 12 · 12345 Musterstadt',recipient:'Anna Bergmann\nLindenstraße 7\n12345 Musterstadt',subject:'Schlüsselübergabe',salutation:'Liebe Frau Bergmann,',bodyText:'vielen Dank für Ihre Hilfe.',closing:'Viele Grüße',showMarks:true,showPunch:true};

test('PDF and Word place the return address directly above the recipient in both letter forms',async()=>{
  for(const [layoutMode,addressTopMm,senderTopMm,foldMarksMm] of [['formA',44.7,39.7,[87,192]],['formB',62.7,57.7,[105,210]]]){
    const state={...letter,layoutMode};
    const {diagnostics}=await createPdfArtifact(state,{PDFDocument,rgb,fontkit,fontBytes});
    const sender=diagnostics.commands.find(c=>c.kind==='sender'),recipient=diagnostics.commands.find(c=>c.kind==='recipient');
    assert.equal(sender.xMm,25);assert.equal(recipient.topMm,addressTopMm);
    assert.ok(sender.bottomMm<=recipient.topMm&&recipient.topMm-sender.bottomMm<2,'No unused postal lines may separate the addresses.');
    const xml=documentXml(state),paragraphs=[...xml.matchAll(/<w:p>[\s\S]*?<\/w:p>/g)].map(m=>m[0]);
    const senderFrame=paragraphs.find(p=>p.includes('Lena Winter ·'));
    const recipientFrame=paragraphs.find(p=>p.includes('Anna Bergmann'));
    const twips=mm=>Math.round(mm*1440/25.4);
    assert.match(senderFrame,new RegExp(`w:x="${twips(25)}"`));
    assert.match(senderFrame,new RegExp(`w:y="${twips(senderTopMm)}"`));
    assert.match(senderFrame,new RegExp(`w:w="${twips(80)}"`));
    assert.match(recipientFrame,new RegExp(`w:y="${twips(addressTopMm)}"`));
    for(const mark of foldMarksMm)assert.match(xml,new RegExp(`w:y="${twips(mark-.4)}"`));
    for(const mark of paragraphs.filter(p=>p.includes('<w:pBdr>')))assert.match(mark,/w:x="0"/);
  }
});

test('a return address that only fits the former wider frame is rejected',async()=>{
  const doc=await PDFDocument.create();doc.registerFontkit(fontkit);const font=await doc.embedFont(fontBytes.regular);
  let text='';while(font.widthOfTextAtSize(text,6)<mmToPt(81))text+='W';
  assert.ok(font.widthOfTextAtSize(text,6)<mmToPt(85));
  assert.equal(fitSingleLine(text,{measure:(value,size)=>font.widthOfTextAtSize(value,size)}).fits,false);
  await assert.rejects(createPdfArtifact({...letter,senderWindowLine:text},{PDFDocument,rgb,fontkit,fontBytes}),e=>e.code==='sender-overflow');
});

test('window letters omit the duplicate sender address on the right and retain reference numbers and contact',async()=>{
  for(const layoutMode of ['formA','formB']){
    const state={...letter,layoutMode,senderStreet:'Ahornweg 12',senderCity:'12345 Musterstadt',senderContact:'lena@example.invalid',theirReference:'AZ-123'};
    const {diagnostics}=await createPdfArtifact(state,{PDFDocument,rgb,fontkit,fontBytes});
    const info=diagnostics.commands.filter(c=>c.kind==='sender-info').map(c=>c.text);
    assert.equal(info.includes(state.senderStreet),layoutMode==='formA');
    assert.equal(info.includes(state.senderCity),layoutMode==='formA');
    assert.ok(info.includes(state.senderContact));
    assert.ok(diagnostics.commands.some(c=>c.kind==='reference'&&c.text.includes('AZ-123')));
    const frames=[...documentXml(state).matchAll(/<w:p>[\s\S]*?<\/w:p>/g)].map(m=>m[0]);
    const right=frames.filter(p=>p.includes('w:x="7087"')&&p.includes('AZ-123')).join('');
    assert.equal(right.includes('Ahornweg 12'),layoutMode==='formA');
    assert.ok(right.includes('lena@example.invalid'));
  }
});
