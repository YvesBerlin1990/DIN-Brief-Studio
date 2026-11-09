import {hashBytes, contentHash, canonicalJson, entityKey, validateEntity, PAYLOAD_LIMIT, SYNC_KINDS} from './sync-data.js';
const hashValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function syncError(code, message) {return Object.assign(new Error(message || code), {code});}
export function syncErrorMessage(error) {
  if (error?.code?.startsWith('auth/')) return 'Bitte die Kontoanmeldung prüfen. Deine lokalen Änderungen bleiben erhalten.';
  const messages = {'sync/network': 'Keine Verbindung. Deine Änderungen bleiben lokal gespeichert und werden später abgeglichen.', 'sync/permission': 'Der Online-Speicher ist noch nicht freigeschaltet oder die E-Mail-Adresse ist noch nicht bestätigt.', 'sync/setup': 'Der Online-Speicher ist noch nicht eingerichtet. Lokal kannst du weiterarbeiten.', 'sync/too-large':'Dieser Eintrag ist für den Abgleich zu groß. Die lokale Fassung bleibt vollständig erhalten.', 'sync/quota': 'Der Online-Speicher ist zurzeit ausgelastet. Deine lokalen Daten bleiben erhalten.', 'sync/changed': 'Während des Abgleichs wurde erneut geändert. Der nächste Abgleich übernimmt diese Änderung.', 'sync/corrupt': 'Übertragene Daten konnten nicht geprüft werden. Der lokale Brief wurde beibehalten.'};
  return messages[error?.code] || 'Der Abgleich wurde unterbrochen. Deine lokalen Daten bleiben erhalten. Bitte erneut versuchen.';
}
async function boundedBytes(response, maximum) {
  if (Number(response.headers.get('Content-Length')) > maximum) throw syncError('sync/corrupt');
  const reader = response.body.getReader(), chunks = []; let size = 0;
  try {for (;;) {const {done, value} = await reader.read(); if (done) break; size += value.length; if (size > maximum) throw syncError('sync/corrupt'); chunks.push(value);}} finally {await reader.cancel().catch(() => {});}
  const result = new Uint8Array(size); let offset = 0; for (const chunk of chunks) {result.set(chunk, offset); offset += chunk.length;} return result;
}
export function createCloudTransport(config, auth, {fetcher = globalThis.fetch,signal} = {}) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw syncError('auth/requires-recent-login');
  const project = `projects/${config.projectId}/databases/(default)/documents`;
  const firestore = (config.emulators?.firestore || 'https://firestore.googleapis.com') + '/v1/';
  const storage = (config.emulators?.storage || 'https://firebasestorage.googleapis.com') + `/v0/b/${config.storageBucket}/o`;
  const itemName = key => `${project}/users/${uid}/items/${key}`;
  const blobName = (area, hash) => `users/${uid}/${area}/${hash}`;
  async function request(url, options = {}, {missing = false, json = true, storageAuth = false} = {}) {
    if (auth.currentUser?.uid !== uid) throw syncError('auth/requires-recent-login');
    let response;
    try {response = await fetcher(url, {...options, headers: {...options.headers, Authorization: `${storageAuth ? 'Firebase' : 'Bearer'} ${await auth.getIdToken()}`}, signal: options.signal || (signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000))});}
    catch (error) {if (error.code?.startsWith('auth/')) throw error; throw syncError(signal?.aborted?'sync/changed':'sync/network');}
    if (response.status === 404 && missing) return null;
    if (!response.ok) {
      const failure=await response.clone().json().catch(()=>({}));
      if(['FAILED_PRECONDITION','ABORTED','ALREADY_EXISTS'].includes(failure.error?.status))throw syncError('sync/changed');
      if ([409, 412].includes(response.status)) throw syncError('sync/changed');
      if (response.status === 401) throw syncError('auth/requires-recent-login');
      if (response.status === 403) throw syncError('sync/permission');
      if (response.status === 404) throw syncError('sync/setup');
      if ([402, 429].includes(response.status)) throw syncError('sync/quota');
      throw syncError('sync/network');
    }
    return json ? response.status === 204 ? {} : response.json() : response;
  }
  function decode(document) {
    const fields = document.fields || {}, result = {};
    for (const [key, value] of Object.entries(fields)) result[key] = value.stringValue ?? value.integerValue ?? value.booleanValue ?? value.timestampValue;
    result.size = Number(result.size); result.schema = Number(result.schema); result.updateTime = document.updateTime; result.key = document.name?.split('/').at(-1);
    if (result.schema !== 1 || !SYNC_KINDS.includes(result.kind) || typeof result.id !== 'string' || typeof result.deleted !== 'boolean' || typeof result.revision !== 'string' || result.revision.length > 80 || !Number.isInteger(result.size) || result.size < 0 || result.size > PAYLOAD_LIMIT || (!result.deleted && (!hashValid(result.hash) || !hashValid(result.payloadHash))) || !/^(document|sender|recipient|snippet|letterhead|words)_[a-f0-9]{64}$/.test(result.key)) throw syncError('sync/corrupt');
    return result;
  }
  async function upload(area, hash, bytes, type) {
    if (!hashValid(hash) || await hashBytes(bytes) !== hash) throw syncError('sync/corrupt');
    const name = blobName(area, hash), url = storage + '/' + encodeURIComponent(name);
    if (await request(url, {}, {missing: true, storageAuth: true})) return;
    const boundary = 'dinbrief-' + crypto.randomUUID();
    const metadata = {name, contentType: type, metadata: {sha256: hash}};
    const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`, bytes, `\r\n--${boundary}--`]);
    try {await request(storage + '?name=' + encodeURIComponent(name), {method: 'POST', headers: {'X-Goog-Upload-Protocol': 'multipart', 'Content-Type': 'multipart/related; boundary=' + boundary}, body}, {storageAuth: true});}
    catch (error) {if (!await request(url, {}, {missing: true, storageAuth: true}).catch(() => null)) throw error;}
  }
  async function download(area, hash, maximum) {
    if (!hashValid(hash)) throw syncError('sync/corrupt');
    const response = await request(storage + '/' + encodeURIComponent(blobName(area, hash)) + '?alt=media', {}, {json: false, storageAuth: true});
    const bytes = await boundedBytes(response, maximum); if (await hashBytes(bytes) !== hash) throw syncError('sync/corrupt'); return bytes;
  }
  async function get(key) {const value = await request(firestore + itemName(key), {}, {missing: true}); return value ? decode(value) : null;}
  async function eraseFiles() {
    for (const area of ['payloads', 'assets']) {
      for (;;) {
        const page = await request(storage + '?prefix=' + encodeURIComponent(`users/${uid}/${area}/`) + '&maxResults=100', {}, {storageAuth: true});
        if (!page.items?.length) break;
        for (const item of page.items) await request(storage + '/' + encodeURIComponent(item.name), {method: 'DELETE'}, {storageAuth: true, missing: true, json: false});
      }
    }
  }
  async function list() {
    const result = []; let pageToken = '';
    do {const page = await request(firestore + `${project}/users/${uid}/items?pageSize=200&pageToken=${encodeURIComponent(pageToken)}`); result.push(...(page.documents || []).map(decode)); pageToken = page.nextPageToken || ''; if (result.length > 10000) throw syncError('sync/quota');} while (pageToken);
    return result;
  }
  async function commit(head, expected) {
    const key = await entityKey(head.kind, head.id), values = {...head, schema: 1}; delete values.key; delete values.updateTime; delete values.updatedAt;
    const fields = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'boolean' ? {booleanValue: value} : typeof value === 'number' ? {integerValue: String(value)} : {stringValue: String(value)}]));
    const response = await request(firestore + project + ':commit', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({writes: [{update: {name: itemName(key), fields}, updateTransforms: [{fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME'}], currentDocument: expected ? {updateTime: expected.updateTime} : {exists: false}}]})});
    return {...head, key, updateTime: response.writeResults[0].updateTime};
  }
  return {
    uid, get, list, commit,
    async prepare(kind, data, device) {
      const clean = validateEntity(kind, data), json = new TextEncoder().encode(canonicalJson({kind, data: clean}));
      if (json.length > PAYLOAD_LIMIT) throw syncError('sync/too-large');
      const compressed = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      if(compressed.length>PAYLOAD_LIMIT)throw syncError('sync/too-large');
      const payloadHash = await hashBytes(compressed); await upload('payloads', payloadHash, compressed, 'application/gzip');
      return {kind, id: clean.id, revision: crypto.randomUUID(), hash: await contentHash(clean), payloadHash, size: compressed.length, deleted: false, device};
    },
    async load(head) {
      if (head.deleted) return null;
      const compressed = await download('payloads', head.payloadHash, PAYLOAD_LIMIT);
      if(compressed.length!==head.size)throw syncError('sync/corrupt');
      const bytes = await boundedBytes(new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))), PAYLOAD_LIMIT);
      const payload = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
      const data = validateEntity(head.kind, payload.data);
      if (payload.kind !== head.kind || data.id !== head.id || await entityKey(head.kind, data.id) !== head.key || await contentHash(data) !== head.hash) throw syncError('sync/corrupt');
      return data;
    },
    uploadAsset: (ref, bytes) => upload('assets', ref.id, bytes, ref.type),
    downloadAsset: ref => download('assets', ref.id, 20 * 1024 * 1024),
    async erase() {
      const heads = await list();
      const removed=[];
      for (const head of heads) removed.push(await commit({kind: head.kind, id: head.id, revision: crypto.randomUUID(), hash: '', payloadHash: '', size: 0, deleted: true, device: 'erase'}, head));
      await eraseFiles();
      return removed;
    },
    async destroy() {
      const control=firestore+`${project}/users/${uid}/control/account`;
      const current=await request(control,{}, {missing:true});
      if(!current)await request(control+'?currentDocument.exists=false',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:{deleting:{booleanValue:true}}})});
      for(const head of await list())await request(firestore+itemName(head.key),{method:'DELETE'},{json:false});
      await eraseFiles();
    },
  };
}
