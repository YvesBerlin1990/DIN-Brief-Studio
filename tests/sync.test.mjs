import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudAuth} from '../public/cloud-auth.js';
import {createSyncManager} from '../public/sync-manager.js';
import {contentHash,entityKey,canonicalJson,validateEntity,readSyncState} from '../public/sync-data.js';
import {createDocument} from '../public/document-library.js';
const memory=()=>{const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key),flush:async()=>{},values};};
const letter=text=>({recipient:'Firma\nStraße 1\n10115 Berlin',subject:'Bitte bearbeiten',bodyText:text,date:'2026-11-08'});
function fakeCloud(){
 const heads=new Map(),payloads=new Map();let calls=0;
 return {heads,payloads,get calls(){return calls;},factory:()=>({
  async list(){calls++;return structuredClone([...heads.values()]);},
  async load(head){return structuredClone(payloads.get(head.payloadHash));},
  async prepare(kind,data,device){const hash=await contentHash(data);payloads.set(hash,structuredClone(data));return {kind,id:data.id,revision:crypto.randomUUID(),hash,payloadHash:hash,size:100,deleted:false,device};},
  async commit(head,expected){const key=await entityKey(head.kind,head.id),current=heads.get(key);if((current?.updateTime||null)!==(expected?.updateTime||null))throw Object.assign(new Error('geändert'),{code:'sync/changed'});const next={...head,key,updateTime:crypto.randomUUID()};heads.set(key,next);return next;},
  uploadAsset:async()=>{},downloadAsset:async()=>{throw new Error('Keine Testdatei');},
  async erase(){heads.clear();},async destroy(){heads.clear();},
 })};
}
function device(t,cloud,documents=[],options={}){
 const storage=options.storage||memory(),auth={currentUser:{uid:'konto-a',emailVerified:true}},entities=documents.map(data=>({kind:'document',data}));let connected=true;
 const manager=createSyncManager({config:{},auth,storage,getScope:()=>auth.currentUser?.uid||'local',getEntities:()=>entities,online:()=>connected,transportFactory:cloud.factory,
  beforeSync:async()=>{},getAsset:async()=>new Uint8Array(),putAsset:async()=>{},inspectAsset:async()=>{},
  async applyEntity(kind,data,id){const index=entities.findIndex(item=>item.kind===kind&&item.data.id===id);if(data){if(index>=0)entities[index]={kind,data:structuredClone(data)};else entities.push({kind,data:structuredClone(data)});}else if(index>=0){if(kind==='document')entities[index].data.deletedAt=new Date().toISOString();else entities.splice(index,1);}},
  async copyConflict(kind,data,id,copyId){const copy={...structuredClone(data),id:copyId};if(kind==='document')copy.title+=' – andere Fassung';entities.push({kind,data:copy});return copy.id;},
  async chooseConflict(){},
 });manager.setAccount('konto-a');t.after(()=>manager.dispose());return {manager,storage,auth,entities,setOnline:value=>{connected=value;}};
}
const configure=(manager,ids,categories={})=>manager.configure({enabled:true,selectedDocuments:ids,categories});

test('local work and a signed-in account with sync disabled make no cloud requests',async t=>{
 const cloud=fakeCloud(),d=device(t,cloud,[createDocument(letter('privat'))]);await d.manager.syncNow();assert.equal(cloud.calls,0);assert.equal(cloud.heads.size,0);
});
test('only explicitly selected letters are uploaded and the other PC receives them',async t=>{
 const cloud=fakeCloud(),chosen=createDocument(letter('gewählt')),privateLetter=createDocument(letter('nur lokal')),a=device(t,cloud,[chosen,privateLetter]),b=device(t,cloud);
 await configure(a.manager,[chosen.id]);await a.manager.syncNow();assert.equal(cloud.heads.size,1);await configure(b.manager,[]);await b.manager.syncNow();assert.equal(b.entities.length,1);assert.equal(b.entities[0].data.letter.bodyText,'gewählt');
});
test('offline changes survive a manager restart and synchronize after reconnecting',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('erst')),a=device(t,cloud,[item]);await configure(a.manager,[item.id]);await a.manager.syncNow();a.setOnline(false);item.letter.bodyText='offline weitergeschrieben';await a.manager.syncNow();assert.equal(a.manager.status.state,'offline');a.manager.dispose();
 const restarted=device(t,cloud,[item],{storage:a.storage});await restarted.manager.syncNow();const head=[...cloud.heads.values()][0];assert.equal(cloud.payloads.get(head.payloadHash).letter.bodyText,'offline weitergeschrieben');
});
test('simultaneous edits preserve both versions durably and can sync both as separate letters',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('gemeinsam')),a=device(t,cloud,[item]),b=device(t,cloud);await configure(a.manager,[item.id]);await a.manager.syncNow();await configure(b.manager,[]);await b.manager.syncNow();
 item.letter.bodyText='Änderung PC A';b.entities[0].data.letter.bodyText='Änderung PC B';await a.manager.syncNow();await b.manager.syncNow();
 assert.equal(b.entities.length,2);assert.deepEqual(new Set(b.entities.map(item=>item.data.letter.bodyText)),new Set(['Änderung PC A','Änderung PC B']));
 const [key,entry]=Object.entries(b.manager.settings.entries).find(([,entry])=>entry.conflict);assert.ok(entry.conflict.otherId);assert.match(b.storage.getItem('din-brief-studio.sync.v1.account.konto-a'),/conflict/);
 await b.manager.resolve(key,'both');await b.manager.syncNow();assert.equal(cloud.heads.size,2);assert.ok(!Object.values(b.manager.settings.entries).some(entry=>entry.conflict));
});
test('a remote final deletion keeps the local copy in the trash and stops re-uploading it',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('aufbewahren')),a=device(t,cloud,[item]),b=device(t,cloud);await configure(a.manager,[item.id]);await a.manager.syncNow();await configure(b.manager,[]);await b.manager.syncNow();a.entities.splice(0,1);await a.manager.syncNow();await b.manager.syncNow();assert.ok(b.entities[0].data.deletedAt);assert.equal(Object.values(b.manager.settings.entries)[0].enabled,false);
});
test('disabling a selected letter stops future uploads without deleting its cloud copy',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('erst')),a=device(t,cloud,[item]);await configure(a.manager,[item.id]);await a.manager.syncNow();await configure(a.manager,[]);item.letter.bodyText='nur hier';await a.manager.syncNow();assert.equal(cloud.payloads.get([...cloud.heads.values()][0].payloadHash).letter.bodyText,'erst');
});
test('contacts and personal words remain local until their category is selected',async t=>{
 const cloud=fakeCloud(),a=device(t,cloud);a.entities.push({kind:'sender',data:{id:'profil',name:'Privat',senderStreet:'Straße 1'}});await configure(a.manager,[]);await a.manager.syncNow();assert.equal(cloud.heads.size,0);await configure(a.manager,[],{contacts:true});await a.manager.syncNow();assert.equal(cloud.heads.size,1);
});
test('email verification is required before transferring any data',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('privat')),a=device(t,cloud,[item]);a.auth.currentUser.emailVerified=false;await configure(a.manager,[item.id]);await a.manager.syncNow();assert.equal(a.manager.status.state,'verify');assert.equal(cloud.calls,0);
});
test('changing accounts while a remote request is running cannot write into another workspace',async t=>{
 const cloud=fakeCloud(),a=device(t,cloud);let release;const gate=new Promise(resolve=>{release=resolve;});cloud.factory=()=>({list:async()=>{await gate;return [];}});
 const b=device(t,cloud);await configure(b.manager,[]);const run=b.manager.syncNow();b.auth.currentUser={uid:'konto-b',emailVerified:true};const changing=b.manager.pauseForAccountChange();release();await Promise.all([run,changing]);b.manager.setAccount('konto-b');assert.equal(b.entities.length,0);assert.equal(b.manager.settings.enabled,false);
});
test('canonical hashes ignore object property order and malformed cloud data is rejected',async()=>{
 assert.equal(await contentHash({b:2,a:1}),await contentHash({a:1,b:2}));assert.notEqual(await contentHash({a:1}),await contentHash({a:2}));assert.throws(()=>validateEntity('words',{id:'personal',words:['<script>']}));assert.throws(()=>validateEntity('document',{id:'bad',letter:null}));assert.equal(readSyncState('{').enabled,false);
});
test('a local save failure stops the upload and leaves the letter available locally',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('Diesen Text behalten')),store=memory();let fail=false;store.flush=async()=>{if(fail)throw new Error('Kein Speicherplatz');};const a=device(t,cloud,[item],{storage:store});await configure(a.manager,[item.id]);fail=true;await a.manager.syncNow();assert.equal(cloud.calls,0);assert.equal(cloud.heads.size,0);assert.equal(item.letter.bodyText,'Diesen Text behalten');assert.equal(a.manager.status.state,'error');
});
test('typing during a download cannot overwrite the new local text',async t=>{
 const cloud=fakeCloud(),item=createDocument(letter('Gemeinsamer Text')),a=device(t,cloud,[item]);await configure(a.manager,[item.id]);await a.manager.syncNow();
 let block=false,release,started;const entered=new Promise(resolve=>{started=resolve;}),gate=new Promise(resolve=>{release=resolve;}),factory=cloud.factory;
 const b=device(t,{factory:()=>{const transport=factory();return {...transport,load:async head=>{if(block){started();await gate;}return transport.load(head);}};}});await configure(b.manager,[]);await b.manager.syncNow();item.letter.bodyText='Fassung vom anderen PC';await a.manager.syncNow();block=true;
 const receiving=b.manager.syncNow();await entered;b.entities[0].data.letter.bodyText='Während der Übertragung geschrieben';block=false;release();await receiving;
 assert.equal(b.entities[0].data.letter.bodyText,'Während der Übertragung geschrieben');await b.manager.syncNow();assert.deepEqual(new Set(b.entities.map(item=>item.data.letter.bodyText)),new Set(['Während der Übertragung geschrieben','Fassung vom anderen PC']));
});
const jwt=claims=>'e30.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.test';
test('logging out during a pending login cannot recreate the cancelled session',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;}),store=memory();const auth=await createCloudAuth({apiKey:'test'},{storage:store,fetcher:async()=>{await gate;return Response.json({localId:'a',email:'a@b.invalid',idToken:jwt({sub:'a'}),refreshToken:'secret',expiresIn:'3600'});}});const pending=auth.signIn('a@b.invalid','secret');await auth.signOut();release();await assert.rejects(pending,error=>error.code==='auth/cancelled');assert.equal(auth.currentUser,null);assert.equal(store.values.size,0);
});
test('Windows session writes are serialized so a completed logout cannot leave old credentials behind',async()=>{
 const {createRequire}=await import('node:module'),{mkdir,mkdtemp}=await import('node:fs/promises');const {createSessionStorage}=createRequire(import.meta.url)('../desktop/secure-session.cjs');await mkdir(new URL('../tmp/',import.meta.url),{recursive:true});const directory=await mkdtemp(new URL('../tmp/session-order-',import.meta.url));let release;const gate=new Promise(resolve=>{release=resolve;});const safe={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async value=>{await gate;return Buffer.from(value);},decryptStringAsync:async bytes=>({result:bytes.toString()})};const storage=createSessionStorage(directory,safe);const saving=storage.save({uid:'a',idToken:'id',refreshToken:'refresh'}),logout=storage.save(null);release();await Promise.all([saving,logout]);assert.equal(await storage.load(),null);
});
test('restoring an encrypted-session descriptor needs no connection and refreshes expired tokens once',async()=>{
 let calls=0,saved=null;
 const auth=await createCloudAuth({apiKey:'test'},{nativeApi:{loadSession:async()=>({uid:'a',email:'a@example.invalid',emailVerified:true,idToken:'old',refreshToken:'refresh-secret',expiresAt:0,remember:true}),saveSession:async value=>{saved=value;}},fetcher:async()=>{calls++;return Response.json({id_token:jwt({sub:'a',email_verified:true}),user_id:'a',refresh_token:'new-secret',expires_in:'3600'});}});
 assert.equal(calls,0);assert.equal(auth.currentUser.uid,'a');const result=await Promise.all([auth.getIdToken(),auth.getIdToken()]);assert.equal(result[0],result[1]);assert.equal(calls,1);assert.equal(saved.refreshToken,'new-secret');assert.ok(!('password' in saved));
});
test('logging out during token refresh does not resurrect the previous session',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});const store=memory();store.setItem('din-brief-studio.cloudSession.v1',JSON.stringify({uid:'a',email:'a@b.invalid',idToken:'old',refreshToken:'secret',expiresAt:0,remember:true}));
 const auth=await createCloudAuth({apiKey:'test'},{storage:store,fetcher:async()=>{await gate;return Response.json({id_token:jwt({sub:'a'}),user_id:'a',expires_in:'3600'});}});const refreshing=auth.getIdToken();await auth.signOut();release();await assert.rejects(refreshing);assert.equal(auth.currentUser,null);assert.equal(store.getItem('din-brief-studio.cloudSession.v1'),null);
});
test('old cached user IDs are never treated as an authenticated cloud session',async()=>{
 const store=memory();store.setItem('din-brief-studio.authSession.v1',JSON.stringify({uid:'forged',email:'other@example.invalid'}));const auth=await createCloudAuth({apiKey:'test'},{storage:store,fetcher:()=>{throw new Error('unexpected request');}});assert.equal(auth.currentUser,null);await assert.rejects(auth.getIdToken());
});
test('passwords are sent to authentication only and are not persisted in the session',async()=>{
 const store=memory(),password='not-persisted-password';const auth=await createCloudAuth({apiKey:'test'},{storage:store,fetcher:async()=>Response.json({localId:'a',email:'a@b.invalid',idToken:jwt({sub:'a',email_verified:true}),refreshToken:'refresh',expiresIn:'3600'})});await auth.signIn('a@b.invalid',password);assert.ok(![...store.values.values()].join('').includes(password));await auth.signOut();assert.equal(store.values.size,0);
});
