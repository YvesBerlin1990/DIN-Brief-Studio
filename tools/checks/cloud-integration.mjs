import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createCloudAuth} from '../../public/cloud-auth.js';
import {createCloudTransport} from '../../public/cloud-transport.js';
import {entityKey} from '../../public/sync-data.js';
import {createDocument} from '../../public/document-library.js';
import {hashAsset} from '../../public/document-assets.js';
const config={apiKey:'emulator-only',projectId:'demo-din-brief',storageBucket:'demo-din-brief.firebasestorage.app',emulators:{auth:'http://127.0.0.1:9098',firestore:'http://127.0.0.1:8088',storage:'http://127.0.0.1:9198'}};
const password='Nur-fuer-den-Test-42!';
const checks=[];
async function account(label,verified=true){
 const auth=await createCloudAuth(config,{storage:null});const email=`${label}-${crypto.randomUUID()}@example.invalid`;await auth.register(email,password,false);
 if(verified){await auth.sendVerification();const result=await(await fetch(`${config.emulators.auth}/emulator/v1/projects/${config.projectId}/oobCodes`)).json();const code=result.oobCodes.find(item=>item.email===email&&item.requestType==='VERIFY_EMAIL').oobCode;
  const response=await fetch(`${config.emulators.auth}/identitytoolkit.googleapis.com/v1/accounts:update?key=emulator-only`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({oobCode:code})});assert.equal(response.status,200);await auth.refreshUser();assert.equal(auth.currentUser.emailVerified,true);
 }
 return auth;
}
async function run(){
 const a=await account('konto-a'),b=await account('konto-b'),unverified=await account('nicht-bestaetigt',false);
 const first=createCloudTransport(config,a),second=createCloudTransport(config,b),uid=a.currentUser.uid;
 const item=createDocument({recipient:'Beispiel GmbH\nHafenstraße 12\n20457 Hamburg',bodyText:'Dieser Brief gehört ausschließlich zu Konto A.',date:'2026-11-08'},'Privater Testbrief');
 const prepared=await first.prepare('document',item,'test-pc-a'),head=await first.commit(prepared,null);assert.deepEqual(await first.load(head),item);checks.push('authenticated snapshot upload/download');
 assert.equal((await first.list()).length,1);assert.equal((await second.list()).length,0);checks.push('separate accounts');
 const documentUrl=`${config.emulators.firestore}/v1/projects/${config.projectId}/databases/(default)/documents/users/${uid}/items/${await entityKey('document',item.id)}`;
 for(const token of [null,await b.getIdToken(),await unverified.getIdToken()]){const r=await fetch(documentUrl,{headers:token?{Authorization:'Bearer '+token}:{}});assert.equal(r.status,403);}checks.push('foreign, unverified and anonymous Firestore reads denied');
 const bytes=new TextEncoder().encode('%PDF-1.7\nfixture\n%%EOF'),ref={id:await hashAsset(bytes),type:'application/pdf',size:bytes.length,name:'beleg.pdf'};
 await first.uploadAsset(ref,bytes);assert.deepEqual(await first.downloadAsset(ref),bytes);checks.push('private attachment transfer');
 const blobUrl=`${config.emulators.storage}/v0/b/${config.storageBucket}/o/${encodeURIComponent(`users/${uid}/assets/${ref.id}`)}?alt=media`;
 for(const token of [null,await b.getIdToken(),await unverified.getIdToken()]){const r=await fetch(blobUrl,{headers:token?{Authorization:'Firebase '+token}:{}});assert.equal(r.status,403);}checks.push('foreign, unverified and anonymous attachment reads denied');
 const changed={...item,title:'Neue Fassung'},next=await first.prepare('document',changed,'test-pc-b');await first.commit(next,head);await assert.rejects(first.commit(prepared,head),error=>error.code==='sync/changed');checks.push('atomic compare-and-set rejects stale writers');
 const bad=await fetch(documentUrl,{method:'PATCH',headers:{Authorization:'Bearer '+await a.getIdToken(),'Content-Type':'application/json'},body:JSON.stringify({fields:{schema:{integerValue:'99'}}})});assert.equal(bad.status,403);checks.push('malformed writes denied by deployed rules');
 await a.resetPassword(a.currentUser.email);checks.push('password reset');
 await first.erase();assert.ok((await first.list()).every(head=>head.deleted));assert.equal((await fetch(blobUrl,{headers:{Authorization:'Firebase '+await a.getIdToken()}})).status,404);checks.push('cloud erase retains deletion markers and removes blobs');
 const again=await first.prepare('document',item,'test-pc-a');await first.commit(again,(await first.list())[0]);await first.destroy();assert.deepEqual(await first.list(),[]);
 await assert.rejects(first.prepare('document',{...item,title:'Darf nicht neu hochgeladen werden'},'old-pc'),error=>error.code==='sync/permission');checks.push('account deletion fence rejects still-valid old tokens');
 const deletedEmail=a.currentUser.email;await a.reauthenticate(password);await a.deleteAccount();await assert.rejects(a.signIn(deletedEmail,password,false));checks.push('account deletion');
 await mkdir('tmp/sync',{recursive:true});await writeFile('tmp/sync/integration.json',JSON.stringify({checks,passed:checks.length},null,2));console.log(JSON.stringify({passed:checks.length,checks}));
}
run().catch(error=>{console.error(error);process.exitCode=1;});
