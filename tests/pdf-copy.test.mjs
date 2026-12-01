import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PDFDocument,PDFName,PDFDict,PDFArray,decodePDFRawStream} from 'pdf-lib';
import {createPdfArtifact} from '../src/renderer/scripts/export/pdf-export.js';

const letter=JSON.parse(await readFile(new URL('./fixtures/pdf-copy-letter.json',import.meta.url),'utf8'));
const fonts=Object.fromEntries(await Promise.all(['sans','serif'].map(async family=>[family,Object.fromEntries(await Promise.all([['regular','400'],['semibold','600'],['italic','400-italic'],['bolditalic','600-italic']].map(async([key,face])=>[key,await readFile(`src/renderer/assets/fonts/source-${family==='sans'?'sans-3':'serif-4'}-${face}.ttf`)])))])));

// Read the text operators and their real ToUnicode maps after reopening the PDF.
// Checking layout diagnostics alone cannot catch corrupt clipboard characters.
async function copiedText(bytes){
 const pdf=await PDFDocument.load(bytes),chunks=[];
 for(const page of pdf.getPages()){
  const maps=new Map(),resources=page.node.Resources().lookup(PDFName.of('Font'),PDFDict);
  for(const [name,ref] of resources.entries()){
   const font=pdf.context.lookup(ref,PDFDict),stream=font.lookup(PDFName.of('ToUnicode'));
   if(!stream)continue;
   const cmap=Buffer.from(decodePDFRawStream(stream).decode()).toString(),map=new Map();
   for(const section of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))for(const match of section[1].matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi))map.set(match[1].toUpperCase(),Buffer.from(match[2],'hex').swap16().toString('utf16le'));
   maps.set(name.toString(),map);
  }
  const contents=page.node.Contents(),streams=contents instanceof PDFArray?contents.asArray().map(ref=>pdf.context.lookup(ref)):[contents];
  let currentFont,currentLine='';
  for(const stream of streams){
   const data=Buffer.from(decodePDFRawStream(stream).decode()).toString();
   for(const match of data.matchAll(/(\/[^\s]+)\s+[\d.]+\s+Tf|<([\da-f]+)>\s*Tj|\b(BT|ET)\b/gi)){
    if(match[3]==='BT'){currentLine='';continue;}
    if(match[3]==='ET'){chunks.push(currentLine);continue;}
    if(match[1]){currentFont=match[1];continue;}
    const map=maps.get(currentFont);assert.ok(map,`Missing Unicode font ${currentFont}`);
    for(const code of match[2].toUpperCase().match(/.{4}/g)||[]){assert.ok(map.has(code),`Missing glyph mapping ${code} in ${currentFont}`);currentLine+=map.get(code);}
   }
  }
 }
 return chunks;
}

for(const family of ['sans','serif'])for(const layoutMode of ['formA','formB'])test(`PDF clipboard letters survive all four styles in ${family} / ${layoutMode}`,async()=>{
 const state={...letter,bodyFont:family,layoutMode};
 const artifact=await createPdfArtifact(state,{fontBytes:fonts.sans,textFontBytes:fonts[family]});
 const chunks=await copiedText(artifact.bytes),text=chunks.join('\n'),combined=chunks.join('');
 assert.doesNotMatch(text,/[\u02af\ufb00-\ufb04]/);
 assert.equal(chunks.filter(chunk=>chunk.includes('schriftlich Pflicht Hälfte Kraft offen treffen Kaffee effizient')).length,4);
 assert.ok(chunks.includes('schriftlich ist auch über Formatwechsel vollständig lesbar.'),'A formatting change must not split a copied word');
 for(const expected of ['Mara Kraft','Stiftstraße 12','Stiftung für Schriftkultur','Schriftliche Auskunft und Unterschrift','Sehr geehrte Frau Hoffmann,','Straße','Grüße','§ 12','19,50 €','„Auskunft“','Černý','Świętojańska','Łódź','André','fi fl ff ffi ffl ft','schriftlich ist auch über Formatwechsel vollständig lesbar.','Unterschrift und Haftpflicht'])assert.ok(combined.includes(expected),`${family}: ${expected} not copied correctly`);
 assert.equal(artifact.diagnostics.pageCount,1);
});

test('the long letter retains all its formerly corrupt ft words and its three pages',async()=>{
 const long=JSON.parse(await readFile(new URL('./fixtures/pagination-long-letter.json',import.meta.url),'utf8'));
 const artifact=await createPdfArtifact(long,{fontBytes:fonts.sans}),text=(await copiedText(artifact.bytes)).join('');
 assert.equal(artifact.diagnostics.pageCount,3);
 for(const word of ['Anschriften','prüfte','Hälfte','Fachkraft'])assert.ok(text.includes(word),word);
 assert.doesNotMatch(text,/[\u02af\ufb00-\ufb04]/);
});
