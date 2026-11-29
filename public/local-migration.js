import { accountStorageKey } from './account-storage.js';
import { readLibrary, createDocument } from './document-library.js';
import { normalizeLetterheads, workspaceAssetRefs } from './document-assets.js';
import { hasMeaningfulDraft } from './letter-layout.js';

const LIBRARY = 'din-brief-studio.library.v1';
const HEADS = 'din-brief-studio.letterheads.v1';
const WORDS = 'din-brief-studio.personalWords.v1';
const DRAFT = 'din-brief-studio.v2';
const COLLECTIONS = ['din-brief-studio.senderProfiles.v1', 'din-brief-studio.recipients.v1', 'din-brief-studio.snippets.v1', HEADS];
const KEYS = [LIBRARY, WORDS, DRAFT, ...COLLECTIONS];
const MARKER = 'din-brief-studio.localMigration.v1';
const PREVIOUS_MARKER = 'din-brief-studio.accountRescue.v1';

function read(storage, key, fallback) {
  const value = storage.getItem(key);
  if (value === null) return structuredClone(fallback);
  // Beschädigte Ablagen nicht stillschweigend als erfolgreich übernommen markieren.
  const parsed = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error('Eine frühere Ablage ist beschädigt.');
  return parsed;
}
function comparable(value) {
  if (Array.isArray(value)) return '[' + value.map(comparable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => JSON.stringify(key) + ':' + comparable(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
async function copyId(scope, kind, id) {
  const bytes = new TextEncoder().encode(JSON.stringify([scope, kind, id]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return 'local-' + [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('');
}

export async function migrateLocalWorkspaces(storage, assetStore) {
  const done = new Set([...read(storage, PREVIOUS_MARKER, []), ...read(storage, MARKER, [])]);
  const scopes = new Set();
  for (const key of storage.keys()) for (const base of KEYS) {
    const prefix = base + '.account.';
    if (key.startsWith(prefix)) {
      const scope = key.slice(prefix.length);
      if (scope && scope !== 'local' && !done.has(scope)) scopes.add(scope);
    }
  }
  let copied = 0;
  for (const scope of scopes) {
    const source = read(storage, accountStorageKey(LIBRARY, scope), []);
    const documents = readLibrary(JSON.stringify(source));
    if (source.length !== documents.length) throw new Error('Eine frühere Briefablage ist beschädigt.');
    const legacyDraft = storage.getItem(accountStorageKey(DRAFT, scope));
    if (!documents.length && legacyDraft) {
      const draft = JSON.parse(legacyDraft);
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('Ein früherer Entwurf ist beschädigt.');
      if (hasMeaningfulDraft(draft)) documents.push({ ...createDocument(draft), id: 'legacy-draft' });
    }
    const heads = normalizeLetterheads(read(storage, accountStorageKey(HEADS, scope), []));
    // Erst alle Anlagen kopieren. Bei einem Fehler bleiben Schlüssel und Marker unverändert.
    for (const ref of workspaceAssetRefs(documents, heads)) await assetStore.put(await assetStore.get(ref.id, scope), 'local');
    const updates = new Map();
    const localKey = accountStorageKey(LIBRARY, 'local');
    const localSource = read(storage, localKey, []);
    const local = readLibrary(JSON.stringify(localSource));
    if (localSource.length !== local.length) throw new Error('Die lokale Briefablage ist beschädigt.');
    for (const document of documents) {
      const id = await copyId(scope, 'document', document.id);
      if (!local.some(item => item.id === id)) { local.push({ ...structuredClone(document), id }); copied++; }
    }
    updates.set(localKey, JSON.stringify(local));
    for (const key of COLLECTIONS) {
      const target = read(storage, accountStorageKey(key, 'local'), []);
      for (const item of read(storage, accountStorageKey(key, scope), [])) {
        const withoutId = value => { const { id, ...content } = value; return content; };
        if (!target.some(value => comparable(withoutId(value)) === comparable(withoutId(item)))) target.push({ ...structuredClone(item), id: await copyId(scope, key, item.id) });
      }
      updates.set(accountStorageKey(key, 'local'), JSON.stringify(target));
    }
    updates.set(accountStorageKey(WORDS, 'local'), JSON.stringify([...new Set([...read(storage, accountStorageKey(WORDS, 'local'), []), ...read(storage, accountStorageKey(WORDS, scope), [])])]));
    done.add(scope);
    updates.set(MARKER, JSON.stringify([...done]));
    // Ohne await zwischen den Änderungen: Der native Speicher übernimmt den
    // gesamten Schnappschuss einschließlich Marker in einer SQLite-Transaktion.
    for (const [key, value] of updates) storage.setItem(key, value);
    await storage.flush();
  }
  return { scopes: scopes.size, copied };
}
