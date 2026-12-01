import {ASSET_FILE_LIMIT,assetIdValid,sniffAssetType,imageSize,hashAsset,bytesToBase64,base64ToBytes,normalizeAssetRef} from './document-assets.js';

export async function createAssetStore(nativeApi,getScope=()=> 'local') {
  const urls=new Map();
  const database=nativeApi?null:await new Promise((resolve,reject)=>{const request=indexedDB.open('din-brief-studio-files',1);request.onupgradeneeded=()=>request.result.createObjectStore('assets');request.onsuccess=()=>resolve(request.result);request.onerror=request.onblocked=()=>reject(new Error('Die Dateiablage konnte nicht geöffnet werden.'));}).catch(()=>null);
  const scope=()=>String(getScope()||'local');
  function operation(mode,callback){return new Promise((resolve,reject)=>{if(!database){reject(new Error('Die Dateiablage ist in diesem Browser nicht verfügbar. Bitte die Windows-App verwenden.'));return;}const transaction=database.transaction('assets',mode),request=callback(transaction.objectStore('assets'));let result;request.onsuccess=()=>{result=request.result;};transaction.oncomplete=()=>resolve(result);transaction.onerror=transaction.onabort=()=>reject(new Error('Die Datei konnte nicht gespeichert oder gelesen werden.'));});}
  async function get(id,owner=scope()) {
    if(!assetIdValid(id))throw new Error('Ungültige Datei.');
    const value=nativeApi?await nativeApi.readAsset(owner,id):await operation('readonly',store=>store.get(`${owner}:${id}`));
    if(!value)throw new Error('Eine zum Brief gehörende Datei fehlt. Bitte eine vollständige Sicherung einlesen.');
    return new Uint8Array(value);
  }
  async function put(bytes,owner=scope()){
    bytes=new Uint8Array(bytes);if(!bytes.length||bytes.length>ASSET_FILE_LIMIT)throw new Error('Eine Datei darf höchstens 20 MB groß sein.');
    const id=await hashAsset(bytes);
    if(nativeApi)await nativeApi.writeAsset(owner,id,bytes);else await operation('readwrite',store=>store.put(bytes,`${owner}:${id}`));return id;
  }
  async function objectUrl(ref) {
    const key=`${scope()}:${ref.id}`;
    if(!urls.has(key))urls.set(key,URL.createObjectURL(new Blob([await get(ref.id)],{type:ref.type})));
    return urls.get(key);
  }
  async function exportAssets(refs) { const result=[];for(const ref of new Map(refs.map(ref=>[ref.id,ref])).values()){const bytes=await get(ref.id);result.push({id:ref.id,type:ref.type,size:bytes.length,data:bytesToBase64(bytes)});}return result; }
  // Für die vollständige Sicherung: Fehlende Dateien verhindern nicht die Sicherung aller übrigen Daten.
  async function exportAvailableAssets(refs) {
    const assets=[],missing=[];
    for(const ref of new Map(refs.map(ref=>[ref.id,ref])).values()){
      let bytes;try{bytes=await get(ref.id);}catch{missing.push(ref.id);continue;}
      assets.push({id:ref.id,type:ref.type,size:bytes.length,data:bytesToBase64(bytes)});
    }
    return {assets,missing};
  }
  async function prepareImport(entries,refs,inspect,{missing=new Set()}={}) {
    if(!Array.isArray(entries)||entries.length>5000)throw new Error('Die Sicherung enthält ungültige Dateien.');
    const byId=new Map();
    for(const entry of entries){
      if(!entry||!assetIdValid(entry.id)||byId.has(entry.id))throw new Error('Die Sicherung enthält ungültige oder doppelte Dateien.');
      const bytes=base64ToBytes(entry.data);
      if(bytes.length!==entry.size||sniffAssetType(bytes)!==entry.type||await hashAsset(bytes)!==entry.id)throw new Error('Eine Datei in der Sicherung ist beschädigt.');
      byId.set(entry.id,{bytes,type:entry.type});
    }
    const prepared=[];
    for(const ref of refs){
      const entry=byId.get(ref.id);if(!entry&&missing.has(ref.id))continue;if(!entry||entry.type!==ref.type||entry.bytes.length!==ref.size)throw new Error(`Die Datei „${ref.name}“ fehlt in der Sicherung oder ist beschädigt.`);
      const checked=await inspect(entry.bytes,ref.name);
      if(checked.type!==ref.type||(ref.type==='application/pdf'&&checked.pages!==ref.pages)||(ref.type!=='application/pdf'&&(checked.width!==ref.width||checked.height!==ref.height)))throw new Error(`Die Angaben zur Datei „${ref.name}“ passen nicht zum Inhalt.`);
      prepared.push({...entry,id:ref.id});
    }
    return prepared;
  }
  async function importAssets(prepared,owner=scope()){for(const entry of prepared)await put(entry.bytes,owner);}
  async function prune(keepIds){
    const owner=scope();
    if(!nativeApi&&!database)return;
    if(nativeApi)await nativeApi.pruneAssets(owner,[...keepIds]);
    else await new Promise((resolve,reject)=>{const transaction=database.transaction('assets','readwrite'),request=transaction.objectStore('assets').openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;const key=String(cursor.key);if(key.startsWith(owner+':')&&!keepIds.has(key.slice(owner.length+1)))cursor.delete();cursor.continue();};transaction.oncomplete=resolve;transaction.onerror=transaction.onabort=()=>reject(new Error('Die Dateiablage konnte nicht bereinigt werden.'));});
    for(const [key,url] of urls)if(key.startsWith(owner+':')&&!keepIds.has(key.slice(owner.length+1))){URL.revokeObjectURL(url);urls.delete(key);}
  }
  async function exportImage(ref,owner=scope()){
    const bytes=await get(ref.id,owner);
    if(ref.type==='image/png')return {bytes,type:ref.type,...imageSize(bytes,ref.type)};
    const bitmap=await createImageBitmap(new Blob([bytes],{type:ref.type}),{imageOrientation:'from-image'});
    try{const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.96));if(!blob)throw new Error('Das Bild konnte nicht vorbereitet werden.');return {bytes:new Uint8Array(await blob.arrayBuffer()),type:'image/jpeg',width:bitmap.width,height:bitmap.height};}finally{bitmap.close();}
  }
  return {get,put,scope,objectUrl,exportAssets,exportAvailableAssets,prepareImport,importAssets,prune,exportImage};
}

export async function inspectAsset(bytes,name,loadPdfLibraries) {
  bytes=new Uint8Array(bytes);
  if(!bytes.length||bytes.length>ASSET_FILE_LIMIT)throw new Error('Eine Datei darf höchstens 20 MB groß sein.');
  const type=sniffAssetType(bytes);
  const extension=type==='application/pdf'?'pdf':type==='image/png'?'png':'jpg';
  const safeName=String(name).replace(/[\\/<>:"|?*\x00-\x1f]/g,'_').replace(/[ .]+$/,'').slice(0,230)||'Datei';
  const filename=(type==='application/pdf'?/\.pdf$/i:type==='image/png'?/\.png$/i:/\.jpe?g$/i).test(safeName)?safeName:`${safeName}.${extension}`;
  const metadata={id:await hashAsset(bytes),name:filename,type,size:bytes.length};
  if(type==='application/pdf'){
    try{await loadPdfLibraries();const pdf=await globalThis.PDFLib.PDFDocument.load(bytes);metadata.pages=pdf.getPageCount();}
    catch(error){if(/encrypt/i.test(String(error)))throw new Error('Bitte eine PDF-Datei ohne Kennwortschutz wählen.');throw new Error('Die PDF-Datei konnte nicht gelesen werden.');}
  }else{
    try{Object.assign(metadata,imageSize(bytes,type));normalizeAssetRef(metadata,true);
      const bitmap=await createImageBitmap(new Blob([bytes],{type}),{imageOrientation:'from-image'});metadata.width=bitmap.width;metadata.height=bitmap.height;bitmap.close();
    }catch(error){if(/zu groß/.test(error.message))throw error;throw new Error('Das Bild konnte nicht gelesen werden. Bitte ein gültiges PNG- oder JPG-Bild wählen.');}
  }
  return normalizeAssetRef(metadata);
}
