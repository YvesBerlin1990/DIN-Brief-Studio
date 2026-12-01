import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {inflateRawSync} from 'node:zlib';
import fontkit from '@pdf-lib/fontkit';
import {PDFDocument,rgb} from 'pdf-lib';
import {createPdfArtifact,formatDate} from '../src/renderer/scripts/export/pdf-export.js';
import {createDocxPackage,createFontMeasureSync,documentXml} from '../src/renderer/scripts/export/docx-export.js';
import {fitSingleLine,findUnresolvedPlaceholders} from '../src/renderer/scripts/letter/letter-layout.js';
import {letterheadLayout} from '../src/renderer/scripts/library/document-assets.js';
import {printableText,describeCharacter} from '../src/renderer/scripts/letter/letter-text.js';

const fontBytes=Object.fromEntries(await Promise.all([['regular','400'],['semibold','600'],['italic','400-italic'],['bolditalic','600-italic']].map(async([style,face])=>[style,await readFile(new URL(`../src/renderer/assets/fonts/source-sans-3-${face}.ttf`,import.meta.url))])));
const options={PDFDocument,rgb,fontkit,fontBytes};
const letter={layoutMode:'formB',senderWindowLine:'Mara Weber · Brunnenstraße 18 · 10119 Berlin',recipient:'Beispiel GmbH\nPostfach 123\n10115 Berlin',place:'Berlin',date:'2026-03-15',subject:'Anfrage',salutation:'Sehr geehrte Damen und Herren,',bodyText:'Text',closing:'Mit freundlichen Grüßen',senderName:'Mara Weber'};

function unzip(bytes) {
  const files=new Map(),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let offset=0;view.getUint32(offset,true)===0x04034b50;){
    const method=view.getUint16(offset+8,true),size=view.getUint32(offset+18,true),nameLength=view.getUint16(offset+26,true),extra=view.getUint16(offset+28,true);
    const name=new TextDecoder().decode(bytes.subarray(offset+30,offset+30+nameLength)),start=offset+30+nameLength+extra,data=bytes.subarray(start,start+size);
    files.set(name,new TextDecoder().decode(method===8?inflateRawSync(data):data));offset=start+size;
  }
  return files;
}

test('the PDF date is the chosen calendar day in every time zone',async()=>{
  assert.equal(formatDate('2026-03-15'),'15.03.2026');
  for(const zone of ['America/Los_Angeles','Pacific/Honolulu','Pacific/Kiritimati']){
    const script=`import('./src/renderer/scripts/export/pdf-export.js').then(m=>process.stdout.write(m.formatDate('2026-03-15')))`;
    const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ:zone}});
    assert.equal(stdout,'15.03.2026',zone);
  }
});

test('Word text drops characters XML forbids and prints tabs as one space like the PDF',()=>{
  const xml=documentXml({...letter,subject:'A\u0001B\u000bC\u001fD￿E',bodyText:'Spalte\tWert\u0008'});
  assert.doesNotMatch(xml,/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/u);
  assert.match(xml,/ABCDE/);
  // Ein Tabulator ist überall ein Leerzeichen (PDF, Vorschau, Word).
  assert.match(xml,/>Spalte Wert</);
  assert.doesNotMatch(xml,/<w:tab\/>/);
});

test('unusual spaces print as spaces and invisible characters are neither measured nor drawn',async()=>{
  assert.equal(printableText('a\tb c　d e\u000bf\u000cg'),'a b c d e f g');
  assert.equal(printableText('Silben­tren​nung⁠﻿'),'Silbentrennung');
  assert.equal(printableText('10 € und 5 km\nneu'),'10 € und 5 km\nneu');
  const {measure}=await createPdfArtifact(letter,{...options,layoutOnly:true});
  assert.equal(measure('Silben­trennung',11,{}),measure('Silbentrennung',11,{}));
  assert.equal(measure('a\tb　c',11,{}),measure('a b c',11,{}));
  // U+2060 and U+3000 have no glyph in the letter font; they used to fail or print as boxes.
  const {diagnostics}=await createPdfArtifact({...letter,subject:'Anfrage⁠­',bodyText:'Spalte\tWert　und mehr Silben­trennung​'},options);
  assert.ok(diagnostics.commands.some(command=>command.kind==='body'));
});

const bidiAndJoiners='‌‍‎‏‪‫‬‭‮⁦⁧⁨⁩';

test('bidi and joiner controls are stripped in PDF and Word instead of blocking the export',async()=>{
  assert.equal(printableText(`Ab${bidiAndJoiners}c`),'Abc');
  const {measure}=await createPdfArtifact(letter,{...options,layoutOnly:true});
  assert.equal(measure(`Ab${bidiAndJoiners}c`,11,{}),measure('Abc',11,{}));
  const state={...letter,subject:`‫Anfrage‬`,recipient:`Beispiel‎ GmbH\nPostfach 123\n10115 Berlin`,bodyText:`Text mit‍ Verbinder${bidiAndJoiners}`};
  const {diagnostics}=await createPdfArtifact(state,options);
  assert.ok(diagnostics.commands.every(command=>!/[‌-‏‪-‮⁦-⁩]/u.test(printableText(command.text||''))));
  const xml=documentXml(state);
  assert.doesNotMatch(xml,/[‌-‏‪-‮⁦-⁩]/u);
  assert.match(xml,/Anfrage/);
});

test('unsupported invisible or control characters are named by their code point',async()=>{
  assert.equal(describeCharacter('\u0001'),'U+0001');
  assert.equal(describeCharacter('\u{e000}'),'U+E000');
  assert.equal(describeCharacter('€'),'€');
  await assert.rejects(createPdfArtifact({...letter,bodyText:'Text\u0001mit Steuerzeichen und \u{e000}'},options),error=>{
    assert.equal(error.code,'unsupported-characters');
    assert.match(error.message,/U\+0001/);assert.match(error.message,/U\+E000/);
    assert.doesNotMatch(error.message,/[\u0001\u{e000}]/u);
    return true;
  });
});

test('carriage returns become line breaks in Word too',()=>{
  const xml=documentXml({...letter,salutation:'Hallo\rWelt',attachments:'Eins\rZwei',bodyText:'Zeile\r\nZweite'});
  assert.doesNotMatch(xml,/\r/);
  assert.match(xml,/>Hallo<\/w:t><\/w:r><w:r><w:br\/><\/w:r>/);
  assert.match(xml,/>Eins</);assert.match(xml,/>Zwei</);
});

test('Word settings follow the schema order of CT_Settings',async()=>{
  const settings=unzip(new Uint8Array(await createDocxPackage(letter).arrayBuffer())).get('word/settings.xml');
  const order=[...settings.matchAll(/<w:(\w+)[ />]/g)].map(match=>match[1]).filter(name=>name!=='settings'&&name!=='compatSetting');
  assert.deepEqual(order,['displayBackgroundShape','embedTrueTypeFonts','defaultTabStop','compat']);
});

test('the shared width cache of the preview stays bounded',async()=>{
  const {measure}=await createPdfArtifact(letter,{...options,layoutOnly:true});
  const width=measure('Wort',11,{});
  for(let index=0;index<12000;index++)measure(`Wort ${index}`,11,{});
  assert.ok(measure.cacheSize()<=5000);
  assert.equal(measure('Wort',11,{}),width);
});

test('a bold single line is measured bold',()=>{
  const measure=(text,size,bold)=>text.length*size*(bold?0.7:0.5);
  const text='x'.repeat(40);
  const regular=fitSingleLine(text,{widthMm:110,maxPt:18,minPt:9,measure});
  const bold=fitSingleLine(text,{widthMm:110,maxPt:18,minPt:9,measure,bold:true});
  assert.ok(bold.fontSizePt<regular.fontSizePt);
  assert.ok(bold.fits&&measure(text,bold.fontSizePt,true)<=110*72/25.4+0.1);
  const layout=letterheadLayout({enabled:true,title:'Kanzlei Mustermann & Partner Rechtsanwälte'},'formB',measure);
  assert.ok(measure(layout.rows[0].text,layout.rows[0].fontSizePt,true)<=165*72/25.4+0.1);
});

test('Word measures text with the same font metrics as the PDF',async()=>{
  const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
  const regular=await pdf.embedFont(fontBytes.regular,{subset:false,features:{liga:false,clig:false,dlig:false,hlig:false}});
  const semibold=await pdf.embedFont(fontBytes.semibold,{subset:false,features:{liga:false,clig:false,dlig:false,hlig:false}});
  const measure=createFontMeasureSync(fontkit,fontBytes);
  for(const text of ['Mara Weber · Brunnenstraße 18 · 10119 Berlin','WWWWW iiiii fi fl','Österreich, 15.03.2026']){
    assert.ok(Math.abs(measure(text,8)-regular.widthOfTextAtSize(text,8))<0.001,text);
    assert.ok(Math.abs(measure(text,18,true)-semibold.widthOfTextAtSize(text,18))<0.001,text);
  }
});

test('Word keeps empty salutation and closing lines like the pagination',()=>{
  const count=xml=>xml.match(/<w:p>/g).length;
  assert.equal(count(documentXml({...letter,salutation:'',closing:''})),count(documentXml(letter)));
});

test('Word continuation pages start at 25 mm and show page numbers only for several pages',async()=>{
  const files=unzip(new Uint8Array(await createDocxPackage(letter).arrayBuffer()));
  assert.match(files.get('word/document.xml'),/<w:pgMar w:top="1417"/);
  assert.match(files.get('word/document.xml'),/<w:footerReference w:type="default"/);
  const footer=files.get('word/footer1.xml');
  assert.match(footer,/ IF .*NUMPAGES.* &gt; 1 &quot;Seite .*PAGE.* von .*NUMPAGES/s);
  assert.match(files.get('[Content_Types].xml'),/footer1\.xml/);
});

test('a real ellipsis counts as an open placeholder',()=>{
  assert.equal(findUnresolvedPlaceholders({bodyText:'Ihr Schreiben vom …'})[0]?.value,'vom …');
  assert.equal(findUnresolvedPlaceholders({subject:'Antwort … folgt'}).length,1);
});
