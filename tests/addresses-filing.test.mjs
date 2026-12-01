import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeAddressFields,buildSenderLine,effectiveSenderLine,buildRecipientAddress,splitRecipientAddress,addressSearch} from '../src/renderer/scripts/letter/address-tools.js';
import {normalizeFiling,setDocumentFiling,localToday,reminderState,dueDocuments,queryDocuments,filingGroups} from '../src/renderer/scripts/library/document-filing.js';
import {createDocument,rememberVersion,parseWorkspaceArchive,importDocument,readLibrary,updateDocument} from '../src/renderer/scripts/library/document-library.js';
import {createPdfArtifact} from '../src/renderer/scripts/export/pdf-export.js';import {documentXml} from '../src/renderer/scripts/export/docx-export.js';
import {PDFDocument,rgb} from 'pdf-lib';import fontkit from '@pdf-lib/fontkit';import {readFile} from 'node:fs/promises';
const old={senderName:'Mara Weber',senderStreet:'Brunnenstraße 18',senderCity:'10119 Berlin',senderWindowLine:'Eigene Rücksendezeile',recipient:'Firma\nPostfach 10 64 38\n53225 Bonn',subject:'Bearbeitung',bodyText:'Bitte prüfen Sie die Zahlung.',salutation:'Guten Tag,',closing:'Mit freundlichen Grüßen',date:'2026-11-07'};

test('automatic return line follows name, address, postbox and country while existing custom lines remain exact',()=>{
 assert.equal(normalizeAddressFields(old).senderWindowMode,'manual');assert.equal(effectiveSenderLine({...old,senderStreet:'Neue Straße'}),'Eigene Rücksendezeile');
 const automatic={...old,senderWindowMode:'auto',senderName:'Mara Weber\nZweiter Name',senderStreet:'Postfach 123',senderCountry:'Schweiz'};
 assert.equal(effectiveSenderLine(automatic),'Mara Weber · Postfach 123 · 10119 Berlin · SCHWEIZ');
 assert.equal(effectiveSenderLine({...old,senderWindowMode:'manual',senderWindowLine:''}),'');
 assert.equal(normalizeAddressFields({...old,senderWindowLine:''}).senderWindowMode,'auto');
});

test('address helper supports German street and postbox formats without duplicating route prefixes',()=>{
 const base={name:'Beispiel GmbH',addition:'Kundenservice',route:'Postfach 10 64 38',postalCode:'53225',city:'Bonn'};
 assert.equal(buildRecipientAddress({...base,kind:'postbox'}),'Beispiel GmbH\nKundenservice\nPostfach 10 64 38\n53225 Bonn');
 assert.equal(buildRecipientAddress({...base,kind:'street',route:'Hafenstraße 12'}),'Beispiel GmbH\nKundenservice\nHafenstraße 12\n53225 Bonn');
 assert.throws(()=>buildRecipientAddress({...base,postalCode:'SW1A 1AA'}),/Ausland/);
 assert.throws(()=>buildRecipientAddress({...base,kind:'postbox',route:'Postfach'}),/Postfachnummer/);
});

test('international builder preserves country-specific locality order and allows alphanumeric or absent postcodes',()=>{
 const fields={kind:'international',name:'Example Ltd',route:'10 Downing Street',locality:'London SW1A 2AA',country:'United Kingdom'};
 assert.equal(buildRecipientAddress(fields),'Example Ltd\n10 Downing Street\nLONDON SW1A 2AA\nUNITED KINGDOM');
 assert.match(buildRecipientAddress({...fields,locality:'Dublin',country:'Irland'}),/DUBLIN\nIRLAND$/);
 assert.throws(()=>buildRecipientAddress({...fields,country:''}),/Zielland/);
 assert.equal(addressSearch([{name:'Müller',recipient:'Hafenstraße 12'}],'muller strasse').length,1);
});

test('address helper reopens complete domestic, postbox and international addresses including additions',()=>{
 const cases=[
  {kind:'street',name:'Beispiel GmbH',addition:'Kundenservice\nFrau Müller',route:'Hafenstraße 12',postalCode:'20457',city:'Hamburg'},
  {kind:'postbox',name:'Beispiel GmbH',route:'10 64 38',postalCode:'53225',city:'Bonn'},
  {kind:'international',name:'Example Ltd',addition:'Accounts',route:'10 Downing Street',locality:'LONDON SW1A 2AA',country:'UNITED KINGDOM'},
 ];
 for(const fields of cases){const address=buildRecipientAddress(fields);assert.equal(buildRecipientAddress(splitRecipientAddress(address,fields.kind)),address);}
 assert.equal(splitRecipientAddress(buildRecipientAddress(cases[1])).kind,'postbox');
});

test('free-form or incomplete addresses are not guessed into helper fields',()=>{
 for(const address of ['', 'Nur ein Name', 'Firma\nSonderzustellung', 'Example Ltd\n10 Downing Street\nLONDON SW1A 2AA\nUNITED KINGDOM'])assert.equal(splitRecipientAddress(address),null);
 assert.equal(splitRecipientAddress('Firma\nStraße 1\n1234 Stadt','street'),null);
});

test('upgrading legacy addresses and filing fields does not change existing versions or last edit dates',()=>{
 const item=createDocument(old);rememberVersion(item,'Vorhanden',{force:true});const before=structuredClone(item);
 assert.equal(updateDocument(item,{...old,...normalizeAddressFields(old)}),false);assert.deepEqual(item,before);
 const restored=readLibrary(JSON.stringify([{...item,filing:undefined}]))[0];assert.equal(restored.updatedAt,item.updatedAt);assert.deepEqual(restored.filing,normalizeFiling());
});

test('filing changes stay outside letter text and history and unchanged forms do not alter activity dates',()=>{
 const item=createDocument(old);rememberVersion(item,'Brief',{force:true});const before=structuredClone(item);
 assert.equal(setDocumentFiling(item,{group:'  Wohnung  ',status:'sent',sentDate:'2026-11-06',reminderDate:'2026-11-10',reminderNote:'PRIVATE-NOTIZ',awaitingReply:true}),true);
 assert.equal(item.filing.group,'Wohnung');assert.deepEqual(item.letter,before.letter);assert.deepEqual(item.revisions,before.revisions);assert.equal(item.updatedAt,before.updatedAt);
 const date=item.filingUpdatedAt;assert.equal(setDocumentFiling(item,item.filing),false);assert.equal(item.filingUpdatedAt,date);
});

test('filing validates dates, status, types and length before saving',()=>{
 for(const filing of [{reminderDate:'2026-02-31'},{status:'unknown'},{awaitingReply:'true'},{reminderNote:'x'.repeat(2001)}])assert.throws(()=>normalizeFiling(filing));
 assert.equal(normalizeFiling({reminderDone:true}).reminderDone,false);
 assert.equal(normalizeFiling({status:'draft',sentDate:'2026-11-07'}).sentDate,'');
 assert.equal(localToday(new Date(2026,0,1,0,30)),'2026-01-01');
});

test('reminders distinguish local today, overdue, upcoming, completed and deleted documents',()=>{
 const today='2026-11-07';assert.equal(reminderState({reminderDate:today},today),'today');assert.equal(reminderState({reminderDate:'2026-11-06'},today),'overdue');assert.equal(reminderState({reminderDate:'2026-11-08'},today),'upcoming');assert.equal(reminderState({reminderDate:today,reminderDone:true},today),'done');
 const documents=[0,1,2,3].map(index=>createDocument(old,'Brief '+index));documents.forEach(item=>item.filing.reminderDate=today);documents[1].filing.reminderDone=true;documents[2].deletedAt=new Date().toISOString();documents[3].filing.reminderDate='2026-12-01';assert.equal(dueDocuments(documents,today).length,1);assert.equal(queryDocuments(documents,{view:'reminders',today}).length,2);
});

test('library searches body, numbers, private notes and attachment names and combines literal search with filters',()=>{
 const a=createDocument({...old,customerId:'KD-42'},'Zahlung'),b=createDocument({...old,bodyText:'Anderer Text',senderWindowMode:'auto'},'Vertrag');a.filing={...normalizeFiling(),group:'Wohnung',status:'sent',reminderNote:'Rückfrage Müller',awaitingReply:true};
 assert.deepEqual(queryDocuments([a,b],{query:'zahlung muller KD-42',group:'group:Wohnung',status:'waiting'}).map(item=>item.id),[a.id]);
 assert.equal(queryDocuments([a,b],{query:'(?=)'}).length,0);assert.equal(queryDocuments([a,b],{query:'auto'}).length,0);assert.equal(queryDocuments([a,b],{group:'none'}).length,1);assert.deepEqual(filingGroups([a,b]),['Wohnung']);
});

test('library sorts upcoming reminders before later dates without losing text or metadata',()=>{
 const a=createDocument(old,'Alpha'),b=createDocument(old,'Zeta');a.filing.reminderDate='2026-12-01';b.filing.reminderDate='2026-11-09';
 assert.equal(queryDocuments([a,b],{sort:'name'})[0].id,a.id);assert.equal(queryDocuments([a,b],{view:'reminders'})[0].id,b.id);assert.equal(queryDocuments([a,b],{view:'reminders',sort:'name'})[0].id,a.id);
});

test('full archives keep filing across copies and reject malformed metadata before partial imports',()=>{
 const item=createDocument(old);item.filing={...normalizeFiling(),group:'Versicherung',status:'ready',reminderDate:'2026-11-12',reminderNote:'Prüfen'};
 const archive={kind:'din-brief-workspace',schemaVersion:4,documents:[item],senderProfiles:[],recipients:[],snippets:[]};const imported=importDocument(parseWorkspaceArchive(JSON.stringify(archive)).documents[0]);assert.deepEqual(imported.filing,item.filing);assert.notEqual(imported.id,item.id);
 archive.documents[0].filing.reminderDate='2026-02-31';assert.throws(()=>parseWorkspaceArchive(JSON.stringify(archive)),/ungültige Briefdaten/);
});

test('PDF and Word print automatic country-aware return addresses while filing notes remain private',async()=>{
 const fontBytes={regular:await readFile(new URL('../src/renderer/assets/fonts/source-sans-3-400.ttf',import.meta.url)),semibold:await readFile(new URL('../src/renderer/assets/fonts/source-sans-3-600.ttf',import.meta.url))};
 const letter={...old,senderWindowMode:'auto',senderStreet:'Postfach 123',senderCountry:'Schweiz',filing:{group:'PRIVATE-GRUPPE',reminderNote:'PRIVATE-NOTIZ'}};
 const result=await createPdfArtifact(letter,{PDFDocument,rgb,fontkit,fontBytes});const text=result.diagnostics.commands.map(command=>command.text).join('\n');assert.match(text,/SCHWEIZ/);assert.doesNotMatch(text,/PRIVATE-/);
 const xml=documentXml(letter);assert.match(xml,/Mara Weber · Postfach 123 · 10119 Berlin · SCHWEIZ/);assert.doesNotMatch(xml,/PRIVATE-/);
 const manual={...letter,senderWindowMode:'manual',senderWindowLine:''};
 const blank=await createPdfArtifact(manual,{PDFDocument,rgb,fontkit,fontBytes});assert.ok(!blank.diagnostics.commands.some(command=>String(command.text||'').includes('Mara Weber · Postfach')));assert.doesNotMatch(documentXml(manual),/Mara Weber · Postfach/);
});
