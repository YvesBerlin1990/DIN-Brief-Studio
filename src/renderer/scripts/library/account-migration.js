import { accountStorageKey, canonicalJson } from './workspace-scope.js';
import { createDocument, parseWorkspaceArchive } from './document-library.js';
import { workspaceAssetRefs, LETTERHEAD_LIMIT } from './document-assets.js';

const LIBRARY = 'din-brief-studio.library.v1';
const DRAFT = 'din-brief-studio.v2';
const WORDS = 'din-brief-studio.personalWords.v1';
const COLLECTIONS = ['senderProfiles', 'recipients', 'snippets', 'letterheads'];
const collectionKey = name => `din-brief-studio.${name}.v1`;
const KEYS = [LIBRARY, DRAFT, WORDS, ...COLLECTIONS.map(collectionKey)];
// Der alte Marker belegte weder Einzelentwürfe noch die vollständige Lesbarkeit einer Ablage.
export const ACCOUNT_MIGRATION_KEY = 'din-brief-studio.accountRescue.v2';

function read(storage, key, fallback) {
  const raw = storage.getItem(key);
  return raw === null ? structuredClone(fallback) : JSON.parse(raw);
}

function readWorkspace(storage, scope, includeDraft = false) {
  const documents = read(storage, accountStorageKey(LIBRARY, scope), []);
  if (!Array.isArray(documents)) throw new Error('Die frühere Briefliste ist beschädigt.');
  if (includeDraft && !documents.length && storage.getItem(accountStorageKey(DRAFT, scope)) !== null) {
    const draft = read(storage, accountStorageKey(DRAFT, scope), {});
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('Der frühere Einzelentwurf ist beschädigt.');
    documents.push({ ...createDocument(draft), id: 'legacy-draft' });
  }
  const collections = Object.fromEntries(COLLECTIONS.map(name => [name, read(storage, accountStorageKey(collectionKey(name), scope), [])]));
  for (const items of Object.values(collections)) {
    if (!Array.isArray(items) || new Set(items.map(item => item?.id)).size !== items.length) throw new Error('Eine frühere Sammlung enthält ungültige oder doppelte Einträge.');
  }
  // Dieselbe strenge Prüfung wie bei Sicherungen: Keine beschädigten Einträge still verwerfen.
  return parseWorkspaceArchive(JSON.stringify({
    kind: 'din-brief-workspace', schemaVersion: 4, documents, ...collections,
    personalWords: read(storage, accountStorageKey(WORDS, scope), []), assets: [],
    missingAssets: workspaceAssetRefs(documents, collections.letterheads).map(ref => ref.id),
  }));
}

async function copyId(scope, kind, id) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([scope, kind, id])));
  return 'local-' + [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

function contentKey(item, document = false) {
  const { id, ...content } = item;
  if (document) content.revisions = (content.revisions || []).map(({ id, ...version }) => version);
  return canonicalJson(content);
}

function merge(current, incoming, document = false) {
  const ids = new Set(current.map(item => item.id));
  const contents = new Set(current.map(item => contentKey(item, document)));
  const result = [...current];
  for (const item of incoming) {
    const key = contentKey(item, document);
    // Inhaltsvergleich erkennt auch Kopien mit Zufalls-IDs aus der bisherigen Übernahme.
    if (ids.has(item.id) || contents.has(key)) continue;
    result.push(item); ids.add(item.id); contents.add(key);
  }
  return result;
}

export async function migrateAccountWorkspaces(storage, assetStore, { beforeCommit = async () => {}, onCommit = () => {} } = {}) {
  const marker = read(storage, ACCOUNT_MIGRATION_KEY, []);
  if (!Array.isArray(marker) || marker.some(scope => typeof scope !== 'string')) throw new Error('Der Stand der früheren Datenübernahme ist beschädigt.');
  const done = new Set(marker), scopes = new Set();
  for (const key of storage.keys()) for (const base of KEYS) {
    const prefix = base + '.account.';
    if (key.startsWith(prefix)) {
      const scope = key.slice(prefix.length);
      if (scope && scope !== 'local' && !done.has(scope)) scopes.add(scope);
    }
  }
  const result = { migrated: 0, copied: 0, failures: [] };
  for (const scope of scopes) {
    let source, copies;
    try {
      source = readWorkspace(storage, scope, true);
      copies = { ...source, documents: [], ...Object.fromEntries(COLLECTIONS.map(name => [name, []])) };
      for (const item of source.documents) {
        const revisions = [];
        for (const version of item.revisions) revisions.push({ ...version, id: await copyId(scope, 'version:' + item.id, version.id) });
        copies.documents.push({ ...item, id: await copyId(scope, 'document', item.id), revisions });
      }
      for (const name of COLLECTIONS) for (const item of source[name]) copies[name].push({ ...item, id: await copyId(scope, name, item.id) });
      // Erst sämtliche Dateien kopieren. Ein Fehler verändert weder Ablagen noch Erfolgsmarker.
      for (const ref of workspaceAssetRefs(source.documents, source.letterheads)) {
        const id = await assetStore.put(await assetStore.get(ref.id, scope), 'local');
        if (id !== ref.id) throw new Error('Eine frühere Anlagendatei ist beschädigt.');
      }
    } catch (error) {
      result.failures.push({ scope, message: error.message });
      continue;
    }
    // Während des Dateikopierens können lokale Änderungen entstehen. Vor dem Zusammenführen sichern
    // und anschließend den neuesten lokalen Stand lesen; direkt nach dem Zusammenführen die UI laden.
    await beforeCommit();
    const local = readWorkspace(storage, 'local');
    const documents = merge(local.documents, copies.documents, true);
    const updates = new Map([[accountStorageKey(LIBRARY, 'local'), JSON.stringify(documents)]]);
    for (const name of COLLECTIONS) {
      const items = merge(local[name], copies[name]);
      if (name === 'letterheads' && items.length > LETTERHEAD_LIMIT) throw new Error('Für die früheren Briefköpfe ist in der lokalen Ablage nicht genug Platz.');
      updates.set(accountStorageKey(collectionKey(name), 'local'), JSON.stringify(items));
    }
    const words = [...new Set([...local.personalWords, ...source.personalWords])];
    if (words.length > 5000) throw new Error('Das zusammengeführte eigene Wörterbuch enthält zu viele Wörter.');
    updates.set(accountStorageKey(WORDS, 'local'), JSON.stringify(words));
    done.add(scope);
    updates.set(ACCOUNT_MIGRATION_KEY, JSON.stringify([...done]));
    // Ohne await: Daten und Marker landen gemeinsam im nächsten SQLite-Schnappschuss.
    for (const [key, value] of updates) storage.setItem(key, value);
    onCommit();
    await storage.flush();
    result.migrated++; result.copied += documents.length - local.documents.length;
  }
  // Nach einem fehlgeschlagenen Speichern bleibt der gemeinsame Schnappschuss wiederholbar.
  await storage.flush();
  return result;
}
