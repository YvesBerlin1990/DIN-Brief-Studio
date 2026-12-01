import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {createPdfArtifact} from '../src/renderer/scripts/export/pdf-export.js';
import {paginateLetter,previewTop} from '../src/renderer/scripts/letter/letter-pagination.js';
import {bodyDocumentFromText,bodyDocumentText,bodyBlocks,wrapStyledRunLines} from '../src/renderer/scripts/letter/letter-text.js';
import {splitLines} from '../src/renderer/scripts/letter/letter-layout.js';

const long=JSON.parse(await readFile(new URL('./fixtures/pagination-long-letter.json',import.meta.url),'utf8'));
const fontBytes=Object.fromEntries(await Promise.all([['regular','400'],['semibold','600'],['italic','400-italic'],['bolditalic','600-italic']].map(async([style,face])=>[style,await readFile(`src/renderer/assets/fonts/source-sans-3-${face}.ttf`)])));
const options={fontBytes};
const {measure}=await createPdfArtifact(long,{...options,layoutOnly:true});
function assertBounds(plan){for(const line of plan.commands){assert.ok(line.topMm>=(line.pageIndex?25:0)-0.001);assert.ok(line.bottomMm<=277.001,JSON.stringify(line));}for(let i=0;i<plan.pageCount;i++)assert.ok(plan.commands.some(line=>line.pageIndex===i));}

test('the reported four-page letter fits three pages without changing text or font',async()=>{
 const before=JSON.stringify(long),preview=paginateLetter(long,measure),pdf=await createPdfArtifact(long,options);
 assert.equal(preview.pageCount,3);assert.equal((await PDFDocument.load(pdf.bytes)).getPageCount(),3);
 assert.deepEqual(preview.commands,pdf.pagination.commands);assert.ok(preview.compactedMm>0&&preview.compactedMm<=2);
 assert.equal(preview.commands.at(-1).pageIndex,preview.commands.findLast(line=>line.kind==='body').pageIndex);
 assert.equal(JSON.stringify(long),before);assertBounds(preview);
});

test('a closing which needs a new page takes the last body lines along',()=>{
 const letter={...long,verticalSpacing:{...long.verticalSpacing,closingSignature:40}};
 const plan=paginateLetter(letter,measure),closing=plan.commands.find(line=>line.kind==='closing');
 assert.equal(plan.pageCount,4);assert.ok(plan.commands.filter(line=>line.kind==='body'&&line.pageIndex===closing.pageIndex).length>=2);
 assert.equal(plan.commands.at(-1).pageIndex,closing.pageIndex);assertBounds(plan);
});

test('one long paragraph keeps its last two lines with the closing',()=>{
 const bodyText='Eine ausführliche Beschreibung zur Prüfung des Umbruchs. '.repeat(150);
 const letter={...long,bodyText,bodyDocument:bodyDocumentFromText(bodyText),verticalSpacing:{...long.verticalSpacing,closingSignature:40}};
 const plan=paginateLetter(letter,measure),end=plan.commands.find(line=>line.kind==='closing');
 assert.ok(plan.commands.filter(line=>line.kind==='body'&&line.pageIndex===end.pageIndex).length>=2);assertBounds(plan);
});

test('source ranges preserve Unicode, hard breaks, list positions and styles',()=>{
 const doc={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'A😀 '},{type:'hard_break'},{type:'hard_break'},{type:'text',text:'Ende',marks:[{type:'strong'}]}]},{type:'ordered_list',attrs:{order:3},content:[{type:'list_item',content:[{type:'paragraph',content:[{type:'text',text:'Eintrag'}]}]}]}]};
 const blocks=bodyBlocks(doc);assert.deepEqual(blocks.map(b=>[b.from,b.to,b.textFrom]),[[0,12,1],[14,23,15]]);
 const lines=wrapStyledRunLines(blocks[0].runs,500,14,measure);
 assert.deepEqual(lines.map(l=>[l.sourceFrom,l.sourceTo]),[[0,3],[5,5],[6,10]]);
 assert.equal(lines.at(-1).runs[0].bold,true);assert.equal(blocks[1].marker,'3.');
 assert.equal(previewTop(2,25),635);
});

test('lists, empty lines and both A4 forms retain all text within printable bounds',()=>{
 for(const form of ['formA','formB'])for(const size of [11,12,14,16]){
  const letter={...long,layoutMode:form,bodyFontSize:size};const plan=paginateLetter(letter,measure);assertBounds(plan);
  const printed=plan.commands.filter(l=>l.kind==='body').map(l=>l.text).join('').replaceAll(/\s/g,'');
  const source=bodyBlocks(letter.bodyDocument).flatMap(b=>b.runs).map(r=>r.text).join('').replaceAll(/\s/g,'');assert.equal(printed,source);
 }
});

test('large closing and signature spacing cannot create blank pages or loops',()=>{
 const letter={...long,closing:'Eine sehr lange Grußformel '.repeat(120),senderName:'Ein mehrzeiliger Name '.repeat(30),verticalSpacing:{...long.verticalSpacing,closingSignature:60}};
 const plan=paginateLetter(letter,measure);assert.ok(plan.pageCount>3&&plan.pageCount<20);assertBounds(plan);
});

test('attachment heading stays with its first entry and signature image stays above the name',()=>{
 const letter={...long,attachments:'Beleg eins\nBeleg zwei',signatureImage:{width:600,height:200},verticalSpacing:{...long.verticalSpacing,closingSignature:40}};
 const plan=paginateLetter(letter,measure,{widthMm:45,heightMm:15,offsetTopMm:-38});
 const name=plan.commands.find(l=>l.kind==='signature');assert.equal(plan.signature.pageIndex,name.pageIndex);assert.ok(plan.signature.topMm+15<name.topMm);
 const heading=plan.commands.find(l=>l.kind==='attachments-title'),entry=plan.commands.find(l=>l.kind==='attachment');assert.equal(heading.pageIndex,entry.pageIndex);assertBounds(plan);
});

test('planning does not persist visual spacers in saved rich text',()=>{
 const before=structuredClone(long.bodyDocument);paginateLetter(long,measure);assert.deepEqual(long.bodyDocument,before);assert.equal(bodyDocumentText(long.bodyDocument),long.bodyText);
});

test('empty inline fields retain a visible writable line',()=>{
 const letter={...long,subject:'',salutation:'',closing:'',senderName:'',bodyText:'',bodyDocument:bodyDocumentFromText('')};
 const plan=paginateLetter(letter,measure);assert.equal(plan.pageCount,1);
 for(const kind of ['subject','salutation','body','closing','signature']){const line=plan.commands.find(line=>line.kind===kind);assert.ok(line);assert.equal(line.text,'');assert.ok(line.bottomMm>line.topMm);}
});

test('a hard break at the end of a paragraph keeps its empty line like Word',()=>{
 assert.equal(wrapStyledRunLines([{text:'a\n'}],500,11,measure).length,2);
 assert.deepEqual(wrapStyledRunLines([{text:'a\n'}],500,11,measure).map(line=>[line.sourceFrom,line.sourceTo]),[[0,1],[2,2]]);
 assert.equal(wrapStyledRunLines([{text:'a\n\n'}],500,11,measure).length,3);
 assert.equal(wrapStyledRunLines([{text:'a'}],500,11,measure).length,1);
 const doc={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Erste Zeile'},{type:'hard_break'}]},{type:'paragraph',content:[{type:'text',text:'Danach'}]}]};
 const plan=paginateLetter({...long,bodyDocument:doc,bodyText:bodyDocumentText(doc)},measure);
 const [first]=plan.blocks.filter(block=>block.kind==='body');
 assert.equal(first.lines.length,2);assert.equal(first.lines[1].text,'');
 const next=plan.commands.find(line=>line.text==='Danach');
 assert.ok(Math.abs(next.topMm-first.lines[1].bottomMm-4.2)<0.001,'der folgende Absatz beginnt erst nach der leeren Zeile');
});

test('lone and Windows carriage returns break lines instead of printing boxes',()=>{
 const lines=wrapStyledRunLines([{text:'a\r\nb\rc'}],500,11,measure);
 assert.deepEqual(lines.map(line=>[line.runs.map(run=>run.text).join(''),line.sourceFrom,line.sourceTo]),[['a',0,1],['b',3,4],['c',5,6]]);
 assert.deepEqual(bodyDocumentFromText('a\rb\r\rc'),bodyDocumentFromText('a\nb\n\nc'));
 assert.deepEqual(splitLines('Beleg eins\rBeleg zwei\r\nBeleg drei'),['Beleg eins','Beleg zwei','Beleg drei']);
 const plan=paginateLetter({...long,subject:'Betreff\rZweite Zeile',attachments:'Eins\rZwei'},measure);
 assert.ok(plan.commands.every(line=>!line.text.includes('\r')));
 assert.equal(plan.commands.filter(line=>line.kind==='subject').length,2);
 assert.equal(plan.commands.filter(line=>line.kind==='attachment').length,2);
});
