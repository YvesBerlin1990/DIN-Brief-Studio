export async function createWorkspaceStorage(nativeApi, browserStorage = globalThis.localStorage) {
  if (!nativeApi) return { getItem: key => browserStorage.getItem(key), setItem: (key, value) => browserStorage.setItem(key, value), removeItem: key => browserStorage.removeItem(key), keys: () => Object.keys(browserStorage), flush: async () => {}, subscribe: () => {} };
  let snapshot = await nativeApi.loadStorage();
  let revision = 0;
  let savedRevision = 0;
  let inFlight;
  let timer;
  const listeners = new Set();
  const notify = status => listeners.forEach(callback => callback(status));
  async function flush() {
    clearTimeout(timer);
    if (inFlight) { await inFlight; return flush(); }
    if (revision === savedRevision) return;
    const sending = revision;
    const data = { ...snapshot };
    inFlight = nativeApi.saveStorage(data);
    try {
      await inFlight;
      savedRevision = sending;
      notify('saved');
    } catch (error) { notify('error'); throw error; }
    finally { inFlight = null; }
    if (revision !== savedRevision) return flush();
  }
  function changed() {
    revision++;
    clearTimeout(timer);
    queueMicrotask(() => notify('pending'));
    timer = setTimeout(() => { void flush().catch(() => {}); }, 80);
  }
  return {
    getItem: key => Object.hasOwn(snapshot, key) ? snapshot[key] : null,
    setItem(key, value) { snapshot[key] = String(value); changed(); },
    removeItem(key) { delete snapshot[key]; changed(); },
    keys: () => Object.keys(snapshot),
    flush,
    subscribe(callback) { listeners.add(callback); return () => listeners.delete(callback); },
  };
}
