import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import hunspell from 'hunspell-asm';
import dictionary from 'dictionary-de';
import { normalizeTypography, normalizeBodyDocument, bodyDocumentFromText, bodyDocumentText, bodyDocumentHtml, bodyBlocks, wrapStyledRuns, wordMatches } from '../public/letter-text.js';
import { createPdfArtifact } from '../public/pdf-export.js';
import { createDocxPackage, documentXml } from '../public/docx-export.js';
import { parseWorkspaceArchive } from '../public/document-library.js';

const rich={type:'doc',content:[
  {type:'paragraph',content:[{type:'text',text:'Bitte '},{type:'text',text:'prüfen',marks:[{type:'strong'}]},{type:'text',text:' Sie '},{type:'text',text:'meinen Brief',marks:[{type:'em'}]},{type:'text',text:'.'}]},
  {type:'bullet_list',content:[{type:'list_item',content:[{type:'paragraph',content:[{type:'text',text:'Erster Punkt'}]}]},{type:'list_item',content:[{type:'paragraph',content:[{type:'text',text:'Zweiter Punkt',marks:[{type:'strong'},{type:'em'}]}]}]}]},
  {type:'ordered_list',attrs:{order:3},content:[{type:'list_item',content:[{type:'paragraph',content:[{type:'text',text:'Nummerierter Punkt'}]}]}]},
]};
const letter={layoutMode:'formB',senderName:'Mara Weber',senderWindowLine:'Mara Weber · Brunnenstraße 18 · 10119 Berlin',recipient:'Beispiel GmbH\nHafenstraße 12\n20457 Hamburg',subject:'Gestalteter Brief',salutation:'Sehr geehrte Damen und Herren,',closing:'Mit freundlichen Grüßen',bodyFont:'serif',bodyFontSize:14,bodyDocument:rich,bodyText:bodyDocumentText(rich),date:'2026-11-07'};
const fontBytes=async prefix=>Object.fromEntries(await Promise.all([['regular','400'],['semibold','600'],['italic','400-italic'],['bolditalic','600-italic']].map(async([key,face])=>[key,await readFile(`public/assets/fonts/${prefix}-${face}.ttf`)])));

test('old plain letters remain editable and unsafe or stale formatting cannot override their text',()=>{
  const plain='Erster Absatz.\nZweite Zeile.\n\nZweiter Absatz.';
  assert.equal(bodyDocumentText(bodyDocumentFromText(plain)),plain);
  assert.equal(bodyDocumentText(normalizeBodyDocument(rich,plain)),plain);
  assert.deepEqual(normalizeTypography({bodyFont:'url(evil)',bodyFontSize:999}),{font:'sans',fontSizePt:11,lineHeightFactor:1.35,label:'Source Sans 3',family:'Source Sans 3',file:'source-sans-3'});
  const malicious={type:'doc',content:[{type:'script',content:[{type:'text',text:'secret'}]}]};
  assert.equal(bodyDocumentText(normalizeBodyDocument(malicious,'<script>alert(1)</script>')),'<script>alert(1)</script>');
  assert.doesNotMatch(bodyDocumentHtml(normalizeBodyDocument(malicious,'<script>alert(1)</script>')),/<script>/);
});

test('styled lists retain text, numbering and marks without storing arbitrary HTML',()=>{
  const normalized=normalizeBodyDocument(rich,bodyDocumentText(rich));
  assert.equal(bodyDocumentText(normalized),'Bitte prüfen Sie meinen Brief.\n\n• Erster Punkt\n• Zweiter Punkt\n3. Nummerierter Punkt');
  const html=bodyDocumentHtml(normalized);
  assert.match(html,/<strong>prüfen<\/strong>/);
  assert.match(html,/<em>meinen Brief<\/em>/);
  assert.match(html,/<ol start="3">/);
  assert.deepEqual(bodyBlocks(normalized).map(block=>block.marker),['','•','•','3.']);
});

test('styled wrapping keeps every character and both marks even within overlong words',()=>{
  const runs=[{text:'ÄÖÜstraße',bold:true},{text:'MITTELTEIL'.repeat(15),bold:true,italic:true},{text:' Ende',italic:true}];
  const lines=wrapStyledRuns(runs,50,12,(text,size)=>Array.from(text).length*size*0.5);
  assert.ok(lines.length>10);
  assert.equal(lines.flat().map(run=>run.text).join('').replaceAll(' ',''),runs.map(run=>run.text).join('').replaceAll(' ',''));
  assert.ok(lines.flat().some(run=>run.bold&&run.italic));
});

test('German offline checker handles compounds, umlauts, suggestions and personal words',async()=>{
  const factory=await hunspell.loadModule();
  const spell=factory.create(factory.mountBuffer(dictionary.aff),factory.mountBuffer(dictionary.dic));
  try {
    for(const word of ['Mobilfunkvertrag','Vertragsende','Rechtschreibfehler','Straße','Grüßen'])assert.equal(spell.spell(word),true,word);
    assert.equal(spell.spell('Rechtschreibfeler'),false);
    assert.ok(spell.suggest('Rechtschreibfeler').includes('Rechtschreibfehler'));
    assert.equal(spell.spell('YvesTestname'),false);spell.addWord('YvesTestname');assert.equal(spell.spell('YvesTestname'),true);
    assert.deepEqual(wordMatches('mara@example.de https://beispiel.invalid/Seite Kündigugn').map(match=>match.word),['Kündigugn']);
  }finally{spell.dispose();}
});

test('PDF embeds actual italic faces and preserves selected size, lists and mixed marks',async()=>{
  const sans=await fontBytes('source-sans-3'),serif=await fontBytes('source-serif-4');
  const artifact=await createPdfArtifact(letter,{PDFDocument,rgb,fontkit,fontBytes:sans,textFontBytes:serif});
  const document=await PDFDocument.load(artifact.bytes);
  assert.equal(document.getTitle(),letter.subject);
  const body=artifact.diagnostics.commands.filter(command=>command.kind==='body');
  assert.ok(body.every(command=>command.fontSizePt===14));
  assert.ok(body.some(command=>command.marker==='•'));
  assert.ok(body.some(command=>command.marker==='3.'));
  assert.ok(body.flatMap(command=>command.runs).some(run=>run.bold&&run.italic&&/SemiboldIt/.test(run.font)));
  const objects=document.context.enumerateIndirectObjects().map(([,object])=>object.toString()).join('\n');
  assert.match(objects,/SourceSerif4-It/);
  assert.match(objects,/SourceSerif4-Semibold/);
});

test('long formatted letters paginate without dropping list items or exceeding the print area',async()=>{
  const content=Array.from({length:100},(_,index)=>({type:'list_item',content:[{type:'paragraph',content:[{type:'text',text:`EINTRAG-${index+1}: ${'Vollständiger Text mit Umlauten äöü. '.repeat(6)}`,marks:[{type:index%2?'em':'strong'}]}]}]}));
  const doc={type:'doc',content:[{type:'ordered_list',content}]};
  const sans=await fontBytes('source-sans-3');
  const result=await createPdfArtifact({...letter,bodyFont:'sans',bodyDocument:doc,bodyText:bodyDocumentText(doc)},{PDFDocument,rgb,fontkit,fontBytes:sans});
  assert.ok(result.diagnostics.pageCount>5);
  for(let index=1;index<=100;index++)assert.ok(result.diagnostics.commands.some(command=>command.text.includes(`EINTRAG-${index}:`)));
  assert.equal(result.diagnostics.commands.filter(command=>command.marker).length,100);
  assert.ok(result.diagnostics.commands.every(command=>command.bottomMm<=277.01));
});

test('Word output uses editable lists and restores original bytes from all embedded font faces',async()=>{
  const sans=await fontBytes('source-sans-3'),serif=await fontBytes('source-serif-4');
  const packageBytes=new Uint8Array(await createDocxPackage(letter,{fonts:{sans,serif}}).arrayBuffer());
  const files=unzipStored(packageBytes),xml=files.get('word/document.xml').toString();
  assert.match(xml,/<w:b\/>/);assert.match(xml,/<w:i\/>/);assert.match(xml,/<w:numPr>/);
  assert.match(xml,/w:val="28"/);assert.match(xml,/Source Serif 4/);
  assert.match(files.get('word/numbering.xml').toString(),/w:startOverride w:val="3"/);
  const table=files.get('word/fontTable.xml').toString();
  const expected=[...Object.values(sans),...Object.values(serif)];let index=0;
  for(const match of table.matchAll(/r:id="(font\d+)" w:fontKey="\{([^}]+)\}"/g)) {
    const bytes=Buffer.from(files.get(`word/fonts/${match[1]}.odttf`));
    const key=Buffer.from(match[2].replaceAll('-',''),'hex').reverse();
    for(let i=0;i<32;i++)bytes[i]^=key[i%16];
    assert.deepEqual(bytes,expected[index++]);
  }
  assert.equal(index,8);
  assert.doesNotMatch(documentXml(letter),/spelling-underline|data-spelling/);
});

test('full backups keep formatted letters and personal words while old backups remain importable',()=>{
  const backup={kind:'din-brief-workspace',schemaVersion:1,documents:[{id:'1',title:'Brief',letter}],senderProfiles:[],recipients:[],snippets:[],personalWords:['YvesTestname']};
  const restored=parseWorkspaceArchive(JSON.stringify(backup));
  assert.deepEqual(restored.documents[0].letter.bodyDocument,rich);
  assert.deepEqual(restored.personalWords,['YvesTestname']);
  delete backup.personalWords;assert.deepEqual(parseWorkspaceArchive(JSON.stringify(backup)).personalWords,[]);
  backup.personalWords=[{invalid:'object'}];assert.throws(()=>parseWorkspaceArchive(JSON.stringify(backup)),/eigene Wörter/);
});

function unzipStored(bytes){
  const data=Buffer.from(bytes),files=new Map();let offset=0;
  while(data.readUInt32LE(offset)===0x04034b50){
    assert.equal(data.readUInt16LE(offset+8),0);
    const size=data.readUInt32LE(offset+18),nameLength=data.readUInt16LE(offset+26),extra=data.readUInt16LE(offset+28);
    const name=data.subarray(offset+30,offset+30+nameLength).toString(),start=offset+30+nameLength+extra;
    files.set(name,data.subarray(start,start+size));offset=start+size;
  }
  return files;
}
