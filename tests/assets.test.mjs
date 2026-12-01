import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {normalizeDocumentExtras,normalizeAssetRef,normalizeLetterheads,workspaceAssetRefs,letterheadLayout,signatureLayout,hashAsset,imageSize,bytesToBase64,sniffAssetType} from '../src/renderer/scripts/library/document-assets.js';
import {createAssetStore} from '../src/renderer/scripts/library/asset-storage.js';
import {createPdfArtifact} from '../src/renderer/scripts/export/pdf-export.js';
import {createDocxPackage} from '../src/renderer/scripts/export/docx-export.js';
import {createDocument,rememberVersion,moveToTrash,parseWorkspaceArchive} from '../src/renderer/scripts/library/document-library.js';
const require=createRequire(import.meta.url),{createStorage}=require('../src/main/storage.cjs'),{createFixtures,unzipStored}=require('../tools/checks/assets-fixtures.cjs');
const fixtures=await createFixtures();
const imageRef=async(bytes,name)=>({id:await hashAsset(bytes),name,type:'image/png',size:bytes.length,...imageSize(bytes,'image/png')});
const logo=await imageRef(fixtures.logo,'logo.png'),signature=await imageRef(fixtures.signature,'unterschrift.png'),image=await imageRef(fixtures.image,'beleg.png');
const pdf={id:await hashAsset(fixtures.pdf),name:'unterlagen.pdf',type:'application/pdf',size:fixtures.pdf.length,pages:2};
const base={layoutMode:'formB',senderName:'Mara Weber',senderStreet:'Brunnenstraße 18',senderCity:'10119 Berlin',senderWindowLine:'Mara Weber · Brunnenstraße 18 · 10119 Berlin',recipient:'Beispiel GmbH\nPostfach 123\n10115 Berlin',date:'2026-11-07',place:'Berlin',subject:'Bitte um Bearbeitung',salutation:'Sehr geehrte Damen und Herren,',bodyText:'bitte bearbeiten Sie mein Anliegen.',closing:'Mit freundlichen Grüßen',...normalizeDocumentExtras({}),letterhead:{enabled:true,title:'Mara Weber',subtitle:'Fotografie und Gestaltung',contact:'mara@example.invalid',footer:'Mara Weber · Berlin\nKontakt: mara@example.invalid',logo},signatureImage:signature,attachmentFiles:[pdf,image],attachments:'Vertragskopie\nIndividuell benannte Unterlage'};
const assets=new Map([[logo.id,fixtures.logo],[signature.id,fixtures.signature],[image.id,fixtures.image],[pdf.id,fixtures.pdf]]);
const fontBytes={regular:await readFile(new URL('../src/renderer/assets/fonts/source-sans-3-400.ttf',import.meta.url)),semibold:await readFile(new URL('../src/renderer/assets/fonts/source-sans-3-600.ttf',import.meta.url))};
const options={PDFDocument,rgb,fontkit,fontBytes,assetResolver:ref=>assets.get(ref.id)};
const native=storage=>({readAsset:async(scope,id)=>storage.readAsset(scope,id),writeAsset:async(scope,id,bytes)=>storage.writeAsset(scope,id,bytes),pruneAssets:async(scope,keep)=>storage.pruneAssets(scope,keep)});

test('old letters gain empty optional files and decorations; malformed and oversized references are rejected',()=>{
  assert.deepEqual(normalizeDocumentExtras({}).attachmentFiles,[]);assert.equal(normalizeDocumentExtras({}).letterhead.enabled,false);
  assert.throws(()=>normalizeAssetRef({...image,name:'..\\evil.exe'}),/Ungültige|Dateiname/);
  assert.throws(()=>normalizeAssetRef({...image,name:'evil.exe'}),/Dateiname/);
  assert.throws(()=>normalizeAssetRef({...image,width:100000,height:100000}),/groß|ungültig/);
  assert.throws(()=>normalizeDocumentExtras({attachmentFiles:Array(21).fill(image)}),/höchstens 20/);
  assert.throws(()=>normalizeDocumentExtras({letterhead:{footer:'eins\nzwei\ndrei'}}),/zwei Zeilen/);
  assert.throws(()=>normalizeLetterheads([{id:'1',name:'Logo',letterhead:{logo:pdf}}]),/Ungültige/);
});

test('header geometry stays above both address layouts and signatures remain inside the chosen signing gap',()=>{
  for(const mode of ['formA','formB']){const layout=letterheadLayout(base.letterhead,mode);assert.ok(layout.rows.at(-1).topMm+layout.rows.at(-1).fontSizePt*25.4/72<(mode==='formA'?19.3:45));assert.ok(layout.logo.topMm+layout.logo.heightMm<(mode==='formA'?19.3:45));}
  const rect=signatureLayout({...base,verticalSpacing:{closingSignature:8}});assert.ok(rect.offsetTopMm+rect.heightMm<=-2);assert.ok(rect.widthMm<=45);
});

test('file collection retains history, trash and saved letterheads while deduplicating identical bytes',()=>{
  const item=createDocument(base);rememberVersion(item,'Gesichert',{force:true});item.letter.signatureImage=null;item.letter.attachmentFiles=[];moveToTrash(item);
  const refs=workspaceAssetRefs([item],[{id:'1',name:'Privat',letterhead:base.letterhead}]);assert.equal(refs.length,4);assert.ok(refs.some(ref=>ref.id===signature.id));
  item.letter.attachmentFiles=[{...image,width:7}];assert.throws(()=>workspaceAssetRefs([item]),/widersprechen/);
});

test('SQLite stores files once per workspace, survives restart and prunes only the requested workspace',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'din-assets-'));let db=createStorage(directory),store=await createAssetStore(native(db),()=> 'local');
  await store.put(fixtures.logo);await store.put(fixtures.logo);await store.put(fixtures.signature,'other');db.save({'din-brief-studio.test':'saved'});db.close();db=createStorage(directory);store=await createAssetStore(native(db),()=> 'local');
  assert.deepEqual(Buffer.from(await store.get(logo.id)),fixtures.logo);
  const backup=join(directory,'Sicherungen',(await readdir(join(directory,'Sicherungen')))[0]),copy=new DatabaseSync(backup,{readOnly:true});assert.equal(copy.prepare('SELECT count(*) AS n FROM assets').get().n,2);copy.close();
  await store.prune(new Set());await assert.rejects(store.get(logo.id),/fehlt/);assert.deepEqual(Buffer.from(await store.get(signature.id,'other')),fixtures.signature);
  assert.throws(()=>db.writeAsset('local',logo.id,fixtures.signature),/beschädigt/);assert.throws(()=>db.readAsset('../outside',logo.id),/Ungültige/);db.close();
});

test('archives retain binaries once and reject damaged bytes or missing references before importing',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'din-archive-')),db=createStorage(directory),store=await createAssetStore(native(db));
  for(const bytes of assets.values())await store.put(bytes);
  const item=createDocument(base);rememberVersion(item,'Gesichert',{force:true});moveToTrash(item);
  const entries=await store.exportAssets(workspaceAssetRefs([item]));assert.equal(entries.length,4);
  const archive={kind:'din-brief-workspace',schemaVersion:3,documents:[item],senderProfiles:[],recipients:[],snippets:[],letterheads:[],assets:entries};
  const parsed=parseWorkspaceArchive(JSON.stringify(archive));assert.equal(parsed.documents[0].revisions.length,1);
  const inspect=async(bytes,name)=>{const id=await hashAsset(bytes),ref=workspaceAssetRefs([item]).find(ref=>ref.id===id);return {...ref,name};};
  assert.equal((await store.prepareImport(parsed.assets,workspaceAssetRefs(parsed.documents),inspect)).length,4);
  const broken=structuredClone(entries);broken[0].data=bytesToBase64(fixtures.signature);await assert.rejects(store.prepareImport(broken,workspaceAssetRefs([item]),inspect),/beschädigt/);
  archive.assets=entries.slice(1);assert.throws(()=>parseWorkspaceArchive(JSON.stringify(archive)),/fehlen Dateien/);db.close();
});

test('combined PDF retains attached PDF dimensions and rotations, orders images and leaves the printed list independent',async()=>{
  const result=await createPdfArtifact(base,options),pdfDoc=await PDFDocument.load(result.bytes);
  assert.equal(result.diagnostics.letterPageCount,1);assert.equal(pdfDoc.getPageCount(),4);
  assert.deepEqual(pdfDoc.getPage(1).getSize(),{width:420,height:300});assert.equal(pdfDoc.getPage(2).getRotation().angle,90);
  assert.deepEqual(result.diagnostics.pages.filter(page=>page.kind==='attachment').map(page=>page.assetId),[pdf.id,pdf.id,image.id]);
  assert.deepEqual(result.diagnostics.commands.filter(command=>command.kind==='attachment').map(command=>command.text),['Vertragskopie','Individuell benannte Unterlage']);
  const reordered=await createPdfArtifact({...base,attachmentFiles:[image,pdf]},options);assert.equal(reordered.diagnostics.pages[1].assetId,image.id);
  const brief=await createPdfArtifact({...base,includeAttachmentFiles:false},options);assert.equal((await PDFDocument.load(brief.bytes)).getPageCount(),1);
});

test('multi-page PDF preserves header space and keeps the image signature with the name',async()=>{
  const long={...base,layoutMode:'formA',includeAttachmentFiles:false,bodyText:Array(55).fill('Bitte prüfen Sie die beigefügten Unterlagen und bestätigen Sie mir die Bearbeitung schriftlich.').join('\n\n')};
  const result=await createPdfArtifact(long,options);assert.ok(result.diagnostics.letterPageCount>1);
  assert.ok(result.diagnostics.commands.filter(command=>command.kind==='letterhead').every(command=>command.bottomMm<19.3));
  const signatureCommand=result.diagnostics.commands.find(command=>command.kind==='signature-image'),name=result.diagnostics.commands.find(command=>command.kind==='signature');
  assert.equal(signatureCommand.pageIndex,name.pageIndex);assert.ok(signatureCommand.bottomMm<name.topMm);
  await assert.rejects(createPdfArtifact({...base,letterhead:{...base.letterhead,title:'😀'}},options),/unterstützt/);
  await assert.rejects(createPdfArtifact(base,{...options,assetResolver:undefined}),/nicht verfügbar/);
});

test('Word package embeds real images and first-page header, repeating footer and floating image signature',async()=>{
  const images=Object.fromEntries([logo,signature].map(ref=>[ref.id,{bytes:assets.get(ref.id),type:ref.type,width:ref.width,height:ref.height}]));
  const files=unzipStored(await createDocxPackage(base,{images}).arrayBuffer());
  assert.deepEqual(files.get(`word/media/${logo.id}.png`),fixtures.logo);assert.deepEqual(files.get(`word/media/${signature.id}.png`),fixtures.signature);
  const main=files.get('word/document.xml').toString(),header=files.get('word/header1.xml').toString();
  assert.match(main,/<w:headerReference w:type="first"/);assert.match(main,/<w:footerReference w:type="first"/);assert.match(main,/<w:footerReference w:type="default"/);
  assert.match(main,/Bildunterschrift/);assert.match(header,/Mara Weber/);assert.match(header,/Logo/);assert.match(files.get('word/footer1.xml').toString(),/Kontakt: mara@example.invalid/);
  assert.doesNotMatch(main,/ANLAGE EINS|beleg.png/);assert.match(files.get('word/_rels/header1.xml.rels').toString(),new RegExp(logo.id));
  assert.throws(()=>createDocxPackage(base),/nicht verfügbar/);
});

test('PDF form attachments retain filled values as page appearances in the combined document',async()=>{
  const source=await PDFDocument.create(),page=source.addPage([400,500]),form=source.getForm(),field=form.createTextField('reference');field.setText('VERTRAG-123');field.addToPage(page,{x:30,y:400,width:220,height:30});
  const bytes=await source.save(),ref={id:await hashAsset(bytes),name:'formular.pdf',type:'application/pdf',size:bytes.length,pages:1};
  const result=await createPdfArtifact({...base,attachmentFiles:[ref]},{...options,assetResolver:asset=>asset.id===ref.id?bytes:assets.get(asset.id)});
  const merged=await PDFDocument.load(result.bytes);assert.equal(merged.getPageCount(),2);assert.equal(merged.getForm().getFields().length,0);
  const original=await PDFDocument.load(bytes);assert.equal(original.getForm().getTextField('reference').getText(),'VERTRAG-123');
});

test('an image signature without a closing still reserves its own gap in PDF and Word',async()=>{
  const state={...base,closing:'',includeAttachmentFiles:false},result=await createPdfArtifact(state,options);
  const image=result.diagnostics.commands.find(item=>item.kind==='signature-image'),lastBody=result.diagnostics.commands.filter(item=>item.kind==='body').at(-1),name=result.diagnostics.commands.find(item=>item.kind==='signature');
  assert.ok(image.topMm>=lastBody.bottomMm);assert.equal(image.pageIndex,name.pageIndex);assert.ok(image.bottomMm<name.topMm);
});
