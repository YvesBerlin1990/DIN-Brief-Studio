import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, readLibrary, updateDocument, rememberVersion, restoreVersion, moveToTrash, restoreFromTrash, importDocument, parseWorkspaceArchive, HISTORY_LIMIT } from '../src/renderer/scripts/library/document-library.js';
import { normalizeDocumentExtras } from '../src/renderer/scripts/library/document-assets.js';

const at = minutes => new Date(Date.UTC(2026, 10, 7, 12, minutes)).toISOString();
const original = { subject:'Mein Anliegen', bodyText:'Bitte um Rückmeldung.', bodyDocument:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Bitte um Rückmeldung.',marks:[{type:'strong'}]}]}]}, bodyFont:'serif', bodyFontSize:14, recipient:'Firma\nPostfach 123\n10115 Berlin', senderName:'Mara Weber', verticalSpacing:{bodyClosing:11.2} };

test('upgrading empty optional file fields preserves the existing history and last edit date',()=>{
  const item=createDocument(original);rememberVersion(item,'Vorhandene Fassung',{force:true,now:at(0)});
  const before=structuredClone(item);
  assert.equal(updateDocument(item,{...normalizeDocumentExtras({}),...original},{forceHistory:true,now:at(1)}),false);
  assert.deepEqual(item,before);
});

test('automatic history keeps the previous saved state, coalesces typing and resumes after two minutes', () => {
  const item=createDocument(original,'Alter Name');
  assert.equal(updateDocument(item,{...original,subject:'Eins'},{now:at(0)}),true);
  assert.equal(item.revisions.length,1);
  assert.deepEqual(item.revisions[0].letter,original);
  updateDocument(item,{...original,subject:'Zwei'},{now:at(1)});
  assert.equal(item.revisions.length,1);
  updateDocument(item,{...original,subject:'Drei'},{now:at(3)});
  assert.equal(item.revisions.length,2);
  assert.equal(item.revisions[1].letter.subject,'Zwei');
  const savedAt=item.updatedAt;
  assert.equal(updateDocument(item,item.letter,{now:at(4)}),false);
  assert.equal(item.updatedAt,savedAt);
});

test('reopening a letter and large changes retain checkpoints even within the automatic interval', () => {
  const item=createDocument(original);
  updateDocument(item,{...original,subject:'Erste Änderung'},{now:at(0)});
  updateDocument(item,{...original,subject:'Nach Neustart'},{now:at(1),forceHistory:true});
  assert.equal(item.revisions.at(-1).letter.subject,'Erste Änderung');
  rememberVersion(item,'Vor dem Vorlagenwechsel',{now:at(1),force:true});
  assert.equal(item.revisions.at(-1).letter.subject,'Nach Neustart');
  assert.equal(item.revisions.at(-1).label,'Vor dem Vorlagenwechsel');
});

test('restoring preserves all letter fields and rich text, and retains the state being replaced', () => {
  const item=createDocument(original,'Mein erster Name');
  const version=rememberVersion(item,'Selbst gesichert',{now:at(0),force:true});
  updateDocument(item,{...original,subject:'Andere Fassung',bodyFont:'sans',bodyFontSize:12},{title:'Neuer Name',now:at(1)});
  const current=structuredClone(item.letter);
  const previous=restoreVersion(item,version,{now:at(2)});
  assert.deepEqual(item.letter,original);
  assert.equal(item.title,'Mein erster Name');
  assert.deepEqual(previous.letter,current);
  assert.equal(previous.title,'Neuer Name');
  restoreVersion(item,previous,{now:at(3)});
  assert.deepEqual(item.letter,current);
  assert.equal(item.title,'Neuer Name');
});

test('history owns its snapshots, does not duplicate identical adjacent entries and stays bounded', () => {
  const item=createDocument(original);
  const first=rememberVersion(item,'Selbst gesichert',{force:true,now:at(0)});
  assert.equal(rememberVersion(item,'Nochmals',{force:true,now:at(1)}).id,first.id);
  assert.equal(item.revisions.length,1);
  item.letter.verticalSpacing.bodyClosing=99;
  assert.equal(first.letter.verticalSpacing.bodyClosing,11.2);
  for(let i=1;i<=45;i++){item.letter.subject=`Stand ${i}`;rememberVersion(item,'Selbst gesichert',{force:true,now:at(i)});}
  assert.equal(item.revisions.length,HISTORY_LIMIT);
  const oldest=structuredClone(item.revisions[0]);
  item.letter.subject='Noch nicht gesicherter Stand';
  restoreVersion(item,item.revisions[0],{now:at(50)});
  assert.deepEqual(item.letter,oldest.letter);
  assert.equal(item.revisions.length,HISTORY_LIMIT);
});

test('large histories retain the latest predecessor without changing the current brief', () => {
  const item=createDocument({bodyText:'x'.repeat(700000)});
  for(let i=0;i<8;i++){item.letter.subject=`Brief ${i}`;rememberVersion(item,'Gesichert',{now:at(i),force:true});}
  assert.ok(item.revisions.length<8);
  assert.equal(item.revisions.at(-1).letter.subject,'Brief 7');
  assert.equal(item.letter.bodyText.length,700000);
});

test('trash survives serialization and restoration retains both rich content and its history', () => {
  const item=createDocument(original,'Aufbewahren');
  rememberVersion(item,'Gesichert',{now:at(0),force:true});
  moveToTrash(item,at(1));
  const restored=readLibrary(JSON.stringify([item]))[0];
  assert.equal(restored.deletedAt,at(1));
  assert.equal(restored.revisions.length,1);
  restoreFromTrash(restored);
  assert.equal(restored.deletedAt,undefined);
  assert.deepEqual(restored.letter,original);
  assert.deepEqual(item.deletedAt,at(1));
});

test('new full backups retain trash and histories, old backups stay supported and imports receive independent ids', () => {
  const item=createDocument(original);
  rememberVersion(item,'Vor dem Wechsel',{now:at(0),force:true});moveToTrash(item,at(1));
  const archive={kind:'din-brief-workspace',schemaVersion:2,documents:[item],senderProfiles:[],recipients:[],snippets:[],personalWords:['Briefname']};
  const parsed=parseWorkspaceArchive(JSON.stringify(archive));
  const imported=importDocument(parsed.documents[0]);
  assert.notEqual(imported.id,item.id);
  assert.notEqual(imported.revisions[0].id,item.revisions[0].id);
  assert.equal(imported.createdAt,item.createdAt);
  assert.equal(imported.deletedAt,item.deletedAt);
  assert.deepEqual(imported.revisions[0].letter,original);
  imported.revisions[0].letter.subject='Nur importierte Fassung';
  assert.equal(item.revisions[0].letter.subject,original.subject);
  archive.schemaVersion=1;delete archive.documents[0].revisions;delete archive.documents[0].deletedAt;
  assert.deepEqual(parseWorkspaceArchive(JSON.stringify(archive)).documents[0].revisions,[]);
});

test('malformed history or trash metadata rejects the entire import rather than reviving or dropping briefs', () => {
  const archive=()=>({kind:'din-brief-workspace',schemaVersion:2,documents:[createDocument(original)],senderProfiles:[],recipients:[],snippets:[]});
  const deleted=archive();deleted.documents[0].deletedAt='kaputt';
  assert.throws(()=>parseWorkspaceArchive(JSON.stringify(deleted)),/ungültige Briefdaten/);
  const bad=archive();bad.documents[0].revisions=[{id:'1',savedAt:at(0),title:'Titel',label:'Fassung',letter:null}];
  assert.throws(()=>parseWorkspaceArchive(JSON.stringify(bad)),/ungültige Briefdaten/);
  const duplicate=archive();duplicate.documents.push(duplicate.documents[0]);
  assert.throws(()=>parseWorkspaceArchive(JSON.stringify(duplicate)),/ungültige Briefdaten/);
  assert.deepEqual(readLibrary('broken JSON'),[]);
});
