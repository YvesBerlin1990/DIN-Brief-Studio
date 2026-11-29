import {newSyncState, readSyncState, contentHash, canonicalJson, entityKey, entityRefs, entityTitle, SYNC_CATEGORIES} from './sync-data.js';
import {createCloudTransport, syncError, syncErrorMessage} from './cloud-transport.js';
const stateKey = uid => `din-brief-studio.sync.v1.account.${uid}`;
export function createSyncManager({config, auth, storage, getScope, getEntities, applyEntity, copyConflict, chooseConflict, getAsset, putAsset, inspectAsset, beforeSync, onChange = () => {}, online = () => globalThis.navigator?.onLine !== false, transportFactory = createCloudTransport}) {
  let owner = '', state = newSyncState(), generation = 0, running = null, observeTimer, runTimer, runController;
  let status = {state: 'local', message: 'Nur auf diesem Gerät gespeichert.', pending: 0};
  let device = storage.getItem('din-brief-studio.syncDevice.v1');
  if (!device) {device = crypto.randomUUID(); storage.setItem('din-brief-studio.syncDevice.v1', device);}
  const notify = patch => {status = {...status, ...patch}; onChange();};
  function save() {if (owner) storage.setItem(stateKey(owner), JSON.stringify(state));}
  function allowed(kind) {return kind === 'document' || state.categories[SYNC_CATEGORIES[kind]];}
  function guard(expected) {if (expected !== generation || !owner || owner !== auth.currentUser?.uid || owner !== getScope()) throw syncError('sync/changed');}
  const lookup = (kind, id) => getEntities().find(item => item.kind === kind && item.data.id === id)?.data || null;
  async function inventory(expected = generation) {
    if (!owner || getScope() !== owner) return;
    const entities = getEntities();
    for (const {kind, data} of entities) {
      if (kind === 'document' || !allowed(kind)) continue;
      const key = await entityKey(kind, data.id); if (expected !== generation) return;
      if (!state.entries[key]) state.entries[key] = {kind, id: data.id, enabled: true, baseHash: null, baseRevision: null};
    }
    let pending = 0;
    for (const entry of Object.values(state.entries)) {
      if (!entry.enabled || !allowed(entry.kind) || entry.conflict) continue;
      const data = entities.find(item => item.kind === entry.kind && item.data.id === entry.id)?.data || null;
      const hash = await contentHash(data); if (expected !== generation) return;
      entry.dirty = hash !== entry.baseHash; if (entry.dirty) pending++;
    }
    save(); return pending;
  }
  function observe() {
    if (!owner || getScope() !== owner) return;
    clearTimeout(observeTimer);
    observeTimer = setTimeout(async () => {
      const expected = generation;
      try {const pending = await inventory(expected); if (expected !== generation) return; notify({pending: pending || 0}); if (state.enabled) schedule(1200);}
      catch {notify({state: 'error', message: 'Die Abgleichliste konnte nicht gespeichert werden. Bitte alle Daten sichern.'});}
    }, 150);
  }
  function schedule(delay = 500) {clearTimeout(runTimer); if (state.enabled) runTimer = setTimeout(() => {void syncNow();}, delay);}
  async function ensureAssets(kind, data, transport, expected) {
    for (const ref of entityRefs(kind, data)) {
      guard(expected);
      try {const bytes = await getAsset(ref.id, owner); if (bytes.length === ref.size) continue;} catch { /* Fetch a missing local asset before exposing the remote document. */ }
      const bytes = await transport.downloadAsset(ref); guard(expected);
      const checked = await inspectAsset(bytes, ref.name); guard(expected);
      if (checked.id !== ref.id || checked.size !== ref.size || checked.type !== ref.type || ['pages', 'width', 'height'].some(key => checked[key] !== ref[key])) throw syncError('sync/corrupt');
      await putAsset(bytes, owner); guard(expected);
    }
  }
  function acknowledge(entry, head) {entry.baseHash = head.hash; entry.baseRevision = head.revision; entry.dirty = false;}
  async function receive(entry, head, local, localHash, transport, expected, conflict) {
    const data = await transport.load(head); guard(expected);
    if (data) await ensureAssets(entry.kind, data, transport, expected);
    await beforeSync(); guard(expected);
    const current=lookup(entry.kind,entry.id),currentJson=canonicalJson(current);
    if (await contentHash(current) !== localHash || canonicalJson(lookup(entry.kind,entry.id))!==currentJson) throw syncError('sync/changed');
    if (conflict && local && data) {
      if (entry.kind === 'words') {
        await applyEntity(entry.kind, {id: 'personal', words: [...new Set([...local.words, ...data.words])]}, entry.id); guard(expected); acknowledge(entry, head); entry.dirty = true;
      } else {
        const copyId='conflict-'+(await contentHash({key:head.key,revision:head.revision})).slice(0,48);
        const otherId = await copyConflict(entry.kind, data, entry.id,copyId); guard(expected);
        acknowledge(entry, head); entry.conflict = {otherId, title: entityTitle(entry.kind, local), remoteDeleted: false};
      }
    } else if (conflict && (local || data)) {
      if (data) {
        const copyId='conflict-'+(await contentHash({key:head.key,revision:head.revision})).slice(0,48);
        const otherId = await copyConflict(entry.kind, data, entry.id,copyId); guard(expected); acknowledge(entry, head); entry.conflict = {otherId, title: entityTitle(entry.kind, data), localDeleted: true};
      } else {
        acknowledge(entry, head); entry.conflict = {otherId: '', title: entityTitle(entry.kind, local), remoteDeleted: true};
      }
    } else {
      await applyEntity(entry.kind, data, entry.id); guard(expected); acknowledge(entry, head);
      if (!data && entry.kind === 'document') entry.enabled = false;
    }
    save(); await storage.flush(); guard(expected);
  }
  async function perform(expected) {
    guard(expected);
    if (!state.enabled) return;
    if (!auth.currentUser.emailVerified) {notify({state: 'verify', message: 'Bitte zuerst deine E-Mail-Adresse bestätigen.'}); return;}
    if (!online()) {notify({state: 'offline', message: 'Offline. Änderungen bleiben lokal gespeichert.'}); return;}
    notify({state: 'syncing', message: 'Daten werden abgeglichen …'});
    await beforeSync(); guard(expected); await inventory(expected); await storage.flush(); guard(expected);
    const transport = transportFactory(config, auth,{signal:runController.signal}), heads = await transport.list(); guard(expected);
    const remote = new Map(heads.map(head => [head.key, head]));
    for (const head of heads) {
      if (await entityKey(head.kind, head.id) !== head.key) throw syncError('sync/corrupt');
      guard(expected);
      if (!state.entries[head.key] && !head.deleted && allowed(head.kind)) state.entries[head.key] = {kind: head.kind, id: head.id, enabled: true, baseHash: null, baseRevision: null};
    }
    for (const [key, entry] of Object.entries(state.entries)) {
      guard(expected);
      if (!entry.enabled || !allowed(entry.kind) || entry.conflict) continue;
      const local = lookup(entry.kind, entry.id), localHash = await contentHash(local), head = remote.get(key) || null;
      guard(expected);
      const localChanged = entry.baseHash === null ? local !== null : localHash !== entry.baseHash;
      const remoteChanged = Boolean(head && head.revision !== entry.baseRevision);
      if (head && head.hash === localHash && (head.deleted || local)) {acknowledge(entry, head); save(); continue;}
      if (remoteChanged) {await receive(entry, head, local, localHash, transport, expected, localChanged); continue;}
      if (!localChanged) continue;
      // Remote item vanished (e.g. purged): re-create it instead of retrying forever.
      if (!head && entry.baseRevision) {entry.baseRevision = null; entry.baseHash = null; if (!local) {entry.dirty = false; save(); continue;}}
      let next;
      if (local) {
        for (const ref of entityRefs(entry.kind, local)) {const bytes = await getAsset(ref.id, owner); guard(expected); await transport.uploadAsset(ref, bytes); guard(expected);}
        next = await transport.prepare(entry.kind, local, device); guard(expected);
      } else next = {kind: entry.kind, id: entry.id, revision: crypto.randomUUID(), hash: '', payloadHash: '', size: 0, deleted: true, device};
      const committed = await transport.commit(next, head); guard(expected); acknowledge(entry, committed); save(); await storage.flush(); guard(expected);
    }
    state.lastSync = new Date().toISOString(); save(); await storage.flush(); guard(expected);
    const pending = await inventory(expected), conflicts = Object.values(state.entries).filter(entry => entry.conflict).length;
    notify({state: conflicts ? 'conflict' : pending ? 'pending' : 'synced', message: conflicts ? 'Es gibt unterschiedliche Fassungen. Beide bleiben erhalten.' : pending ? 'Weitere Änderungen warten auf den Abgleich.' : 'Ausgewählte Daten sind abgeglichen.', pending: pending || 0});
    schedule(pending ? 1200 : 60000);
  }
  async function syncNow() {
    clearTimeout(runTimer);
    if(!owner||!state.enabled)return;
    if (running) return running;
    const expected = generation;
    runController=new AbortController();
    running = perform(expected).catch(error => {if (expected === generation) {notify({state: ['sync/changed','sync/busy'].includes(error.code) ? 'pending' : 'error', message: error.code==='sync/busy'?'Der Abgleich folgt nach dem Schließen des Bearbeitungsfensters.':syncErrorMessage(error)}); schedule(error.code === 'sync/changed' ? 1500 : error.code==='sync/busy'?10000:60000);}}).finally(() => {running = null;onChange();});
    return running;
  }
  return {
    get status() {return {...status};},
    get settings() {return structuredClone(state);},
    isBusy(){return Boolean(running);},
    async pauseForAccountChange() {generation++; runController?.abort();clearTimeout(observeTimer); clearTimeout(runTimer); if (running) await running; await storage.flush();},
    setAccount(uid) {
      generation++;runController?.abort(); clearTimeout(observeTimer); clearTimeout(runTimer); owner = uid || ''; state = owner ? readSyncState(storage.getItem(stateKey(owner))) : newSyncState();
      notify({state: owner ? state.enabled ? 'pending' : 'paused' : 'local', message: owner ? state.enabled ? 'Abgleich wird vorbereitet.' : 'Der Abgleich ist ausgeschaltet.' : 'Nur auf diesem Gerät gespeichert.', pending: 0});
      observe(); schedule();
    },
    async configure({enabled, selectedDocuments, categories}) {
      if (!owner || owner !== getScope()) throw syncError('auth/requires-recent-login');
      const expected=++generation;runController?.abort();clearTimeout(runTimer); if (running) await running;guard(expected);
      state.enabled = enabled; Object.assign(state.categories, categories);
      const selected = new Set(selectedDocuments);
      for (const entry of Object.values(state.entries)) entry.enabled = entry.kind === 'document' ? selected.has(entry.id) : Boolean(allowed(entry.kind));
      for (const id of selected) {const key = await entityKey('document', id);guard(expected);state.entries[key] ||= {kind: 'document', id, baseHash: null, baseRevision: null}; state.entries[key].enabled = true;}
      save(); await storage.flush();guard(expected);notify({state: enabled ? 'pending' : 'paused', message: enabled ? 'Ausgewählte Daten werden abgeglichen.' : 'Abgleich pausiert. Du kannst lokal weiterarbeiten.'}); observe(); schedule(100);
    },
    async resolve(key, choice) {
      const expected=++generation;runController?.abort();clearTimeout(runTimer);if(running)await running;guard(expected);
      const entry = state.entries[key]; if (!entry?.conflict) return;
      await beforeSync({resolving:true});guard(expected); const conflict = entry.conflict;
      if (choice === 'other') {await chooseConflict(entry.kind, entry.id, conflict.otherId, conflict.remoteDeleted);if(conflict.remoteDeleted)entry.enabled=false;}
      if (choice === 'both' && conflict.otherId) {const otherKey = await entityKey(entry.kind, conflict.otherId); state.entries[otherKey] = {kind: entry.kind, id: conflict.otherId, enabled: true, baseHash: null, baseRevision: null};}
      guard(expected);delete entry.conflict; save(); await storage.flush();guard(expected);observe(); onChange(); schedule(100);
    },
    async eraseCloud() {
      const expected=++generation;runController?.abort();clearTimeout(runTimer); if (running) await running;guard(expected);runController=new AbortController();
      const removed=await transportFactory(config, auth,{signal:runController.signal}).erase();guard(expected);
      const entries=state.entries;for(const entry of Object.values(entries)){entry.enabled=false;delete entry.conflict;}
      for(const head of removed||[])entries[head.key]={kind:head.kind,id:head.id,enabled:false,baseHash:'',baseRevision:head.revision};
      state = newSyncState();state.entries=entries; save(); await storage.flush();guard(expected); notify({state: 'paused', message: 'Die Online-Kopien wurden entfernt. Die lokalen Daten bleiben erhalten.'});
    },
    async destroyCloud() {
      const expected=++generation;runController?.abort();clearTimeout(runTimer);if(running)await running;guard(expected);runController=new AbortController();
      await transportFactory(config,auth,{signal:runController.signal}).destroy();guard(expected);state=newSyncState();save();await storage.flush();guard(expected);
      notify({state:'paused',message:'Die Online-Daten des Kontos wurden entfernt.'});
    },
    observe, syncNow,
    dispose() {generation++;runController?.abort();clearTimeout(observeTimer); clearTimeout(runTimer);},
  };
}
