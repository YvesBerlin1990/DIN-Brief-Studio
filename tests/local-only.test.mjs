import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { migrateLocalWorkspaces } from '../public/local-migration.js';
import { createDocument } from '../public/document-library.js';
import { createWorkspaceStorage } from '../public/workspace-storage.js';
const { installLocalOnlyPolicy } = createRequire(import.meta.url)('../desktop/local-only.cjs');
const library = scope => `din-brief-studio.library.v1.account.${scope}`;
const words = scope => `din-brief-studio.personalWords.v1.account.${scope}`;
const letter = () => createDocument({subject:'Lokaler Testbrief',bodyText:'Diese Daten bleiben auf dem PC.'});
const memory = values => ({
  getItem:key=>values[key]??null, setItem:(key,value)=>{values[key]=value;},
  keys:()=>Object.keys(values), flush:async()=>{},
});

test('the application session blocks remote protocols while local resources remain usable', () => {
  let handler;
  installLocalOnlyPolicy({webRequest:{onBeforeRequest:(_filter,listener)=>{handler=listener;}}});
  for (const url of ['https://example.invalid/','http://127.0.0.1:9098/','wss://example.invalid/','ws://127.0.0.1:8088/','ftp://example.invalid/','studio://foreign/file','invalid']) {
    handler({url}, result=>assert.equal(result.cancel,true,url));
  }
  for (const url of ['studio://app/index.html','file:///C:/app/public/index.html','blob:studio://app/123','data:image/png;base64,AA==']) {
    handler({url}, result=>assert.equal(result.cancel,false,url));
  }
});

test('earlier workspace documents and metadata migrate locally once without changing their originals', async () => {
  const old = letter(), current = letter();
  const attachment = {id:'a'.repeat(64),name:'beleg.pdf',type:'application/pdf',size:10,pages:1};
  old.letter.attachmentFiles = [attachment];
  const values = {[library('earlier')]:JSON.stringify([old]),[library('local')]:JSON.stringify([current]),[words('earlier')]:JSON.stringify(['Briefwort'])};
  const original = values[library('earlier')];
  const store = memory(values);
  const before = structuredClone(values);
  await assert.rejects(migrateLocalWorkspaces(store,{get:async()=>{throw Error('Anlage fehlt');}}),/Anlage fehlt/);
  assert.deepEqual(values,before);
  const assets = {get:async(id,scope)=>{assert.equal(id,attachment.id);assert.equal(scope,'earlier');return new Uint8Array([1,2,3]);},put:async(bytes,scope)=>{assert.deepEqual([...bytes],[1,2,3]);assert.equal(scope,'local');}};
  assert.equal((await migrateLocalWorkspaces(store,assets)).copied,1);
  assert.equal(JSON.parse(values[library('local')]).length,2);
  assert.equal(values[library('earlier')],original);
  assert.deepEqual(JSON.parse(values[words('local')]),['Briefwort']);
  assert.equal((await migrateLocalWorkspaces(store,{})).copied,0);
  assert.equal(JSON.parse(values[library('local')]).length,2);
});

test('metadata-only workspaces are recovered and failed commits can be retried without duplicate copies', async () => {
  const old = letter();
  let persisted = {[library('old')]:JSON.stringify([old]),[words('words-only')]:JSON.stringify(['Eigenwort'])};
  let fail = true;
  const native={loadStorage:async()=>structuredClone(persisted),saveStorage:async value=>{if(fail)throw Error('Datenträger voll');persisted={...value};}};
  const store=await createWorkspaceStorage(native,null);
  await assert.rejects(migrateLocalWorkspaces(store,{}),/Datenträger voll/);
  assert.equal(persisted[library('local')],undefined);
  fail=false;
  await migrateLocalWorkspaces(store,{});
  await store.flush();
  assert.equal(JSON.parse(persisted[library('local')]).length,1);
  assert.deepEqual(JSON.parse(persisted[words('local')]),['Eigenwort']);
  const restarted=await createWorkspaceStorage(native,null);
  assert.equal((await migrateLocalWorkspaces(restarted,{})).copied,0);
});

test('a corrupt earlier workspace is preserved and never marked as migrated', async () => {
  const values={[library('broken')]:'broken JSON',[library('local')]:JSON.stringify([letter()])};
  const before=structuredClone(values);
  await assert.rejects(migrateLocalWorkspaces(memory(values),{}));
  assert.deepEqual(values,before);
});

test('single drafts from before the document library migrate without replacing existing local letters', async () => {
  const draft={subject:'Früherer Einzelentwurf',bodyText:'Dieser Zwischenstand bleibt erhalten.'};
  const oldKey='din-brief-studio.v2.account.earliest';
  const values={[oldKey]:JSON.stringify(draft),[library('local')]:JSON.stringify([letter()])};
  const store=memory(values);
  assert.equal((await migrateLocalWorkspaces(store,{})).copied,1);
  const documents=JSON.parse(values[library('local')]);
  assert.equal(documents.length,2);
  assert.equal(documents[1].letter.bodyText,draft.bodyText);
  assert.equal(values[oldKey],JSON.stringify(draft));
  assert.equal((await migrateLocalWorkspaces(store,{})).copied,0);
});
