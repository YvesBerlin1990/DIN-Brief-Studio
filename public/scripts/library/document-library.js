import { normalizeLetterheads, normalizeDocumentExtras, workspaceAssetRefs, assetIdValid, ASSET_FILE_LIMIT } from './document-assets.js';
import { normalizeAddressFields } from '../letter/address-tools.js';
import { normalizeFiling } from './document-filing.js';
export const HISTORY_LIMIT = 30;
export const HISTORY_INTERVAL_MS = 2 * 60 * 1000;
const HISTORY_BYTES = 2 * 1024 * 1024;
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
function comparableLetter(letter) {
  const extras=normalizeDocumentExtras(letter),value={...letter,...extras,...normalizeAddressFields(letter)};
  // Adding empty optional fields during an upgrade is not a new letter version.
  if(!extras.attachmentFiles.length)delete value.attachmentFiles;
  if(extras.includeAttachmentFiles)delete value.includeAttachmentFiles;
  if(!extras.signatureImage)delete value.signatureImage;
  if(extras.signatureWidthMm===45)delete value.signatureWidthMm;
  if(!extras.letterhead.enabled&&!extras.letterhead.title&&!extras.letterhead.subtitle&&!extras.letterhead.contact&&!extras.letterhead.footer&&!extras.letterhead.logo)delete value.letterhead;
  return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))));
}
const same = (a, b) => a.title === b.title && comparableLetter(a.letter) === comparableLetter(b.letter);
const validVersion = value => record(value) && typeof value.id === 'string' && typeof value.title === 'string' && typeof value.label === 'string' && timestamp(value.savedAt) && record(value.letter);
function validFiling(value){try{normalizeFiling(value.filing);return value.filingUpdatedAt===undefined||timestamp(value.filingUpdatedAt);}catch{return false;}}
const validDocument = value => record(value) && typeof value.id === 'string' && typeof value.title === 'string' && record(value.letter)
  && validFiling(value) && (value.deletedAt === undefined || timestamp(value.deletedAt))
  && (value.revisions === undefined || (Array.isArray(value.revisions) && value.revisions.length <= HISTORY_LIMIT && value.revisions.every(validVersion) && new Set(value.revisions.map(item => item.id)).size === value.revisions.length));

export const TITLE_LIMIT = 120;
export const clampTitle = value => String(value ?? '').slice(0, TITLE_LIMIT);

export function createDocument(letter, title = '') {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title: clampTitle(title || letter.subject || 'Unbenannter Brief') || 'Unbenannter Brief', createdAt: now, updatedAt: now, letter: structuredClone(letter), revisions: [], filing:normalizeFiling() };
}

export function rememberVersion(document, label = 'Automatisch gesichert', { now = new Date().toISOString(), force = false } = {}) {
  document.revisions ||= [];
  const last = document.revisions.at(-1);
  if (last && same(last, document)) {
    if (force && last.label === 'Automatisch gesichert') last.label = label;
    return last;
  }
  if (!force && last && Date.parse(now) - Date.parse(last.savedAt) < HISTORY_INTERVAL_MS) return null;
  const version = { id: crypto.randomUUID(), savedAt: now, label, title: document.title, letter: structuredClone(document.letter) };
  document.revisions.push(version);
  // The current brief is separate. A very large brief still keeps its latest predecessor.
  while (document.revisions.length > HISTORY_LIMIT || (document.revisions.length > 1 && new TextEncoder().encode(JSON.stringify(document.revisions)).length > HISTORY_BYTES)) document.revisions.shift();
  return version;
}

export function updateDocument(document, letter, { title = document.title, now = new Date().toISOString(), forceHistory = false } = {}) {
  if (same(document, { title, letter })) return false;
  rememberVersion(document, 'Automatisch gesichert', { now, force: forceHistory });
  document.letter = structuredClone(letter);
  document.title = title;
  document.updatedAt = now;
  return true;
}

export function restoreVersion(document, version, { now = new Date().toISOString() } = {}) {
  if (!validVersion(version)) throw new Error('Diese Fassung kann nicht wiederhergestellt werden.');
  // Copy first: retaining the current state can evict the oldest entry.
  const selected = structuredClone(version);
  const previous = rememberVersion(document, 'Vor der Wiederherstellung', { now, force: true });
  document.letter = selected.letter;
  document.title = selected.title;
  document.updatedAt = now;
  return previous;
}

export function moveToTrash(document, now = new Date().toISOString()) { document.deletedAt = now; }
export function restoreFromTrash(document) { delete document.deletedAt; }

function libraryEntry(item) {
  return {
    id: item.id, title: clampTitle(item.title),
    createdAt: timestamp(item.createdAt) ? item.createdAt : new Date().toISOString(),
    updatedAt: timestamp(item.updatedAt) ? item.updatedAt : new Date().toISOString(),
    letter: structuredClone(item.letter), revisions: structuredClone(item.revisions || []).map(version => ({ ...version, title: clampTitle(version.title) })),
    filing:normalizeFiling(item.filing),...(item.filingUpdatedAt?{filingUpdatedAt:item.filingUpdatedAt}:{}),
    ...(item.deletedAt ? { deletedAt: item.deletedAt } : {}),
  };
}

// Streng: nur vollständig gültige Briefe (für Sicherungen, die als Ganzes geprüft werden).
export function readLibrary(value) {
  try {
    const data = JSON.parse(value || '[]');
    if (!Array.isArray(data)) return [];
    return data.filter(validDocument).map(libraryEntry);
  } catch { return []; }
}

// Tolerant für die gespeicherte Ablage: Briefe mit einzelnen fehlerhaften Angaben werden repariert
// statt verworfen. Was sich nicht retten lässt, meldet die Funktion, damit es aufbewahrt werden kann.
export function inspectLibrary(value) {
  let data;
  try { data = JSON.parse(value || '[]'); } catch { return { documents: [], rejected: [], repaired: 0, unreadable: true }; }
  if (!Array.isArray(data)) return { documents: [], rejected: [], repaired: 0, unreadable: true };
  const documents = [], rejected = [], ids = new Set();
  let repaired = 0;
  for (const item of data) {
    if (validDocument(item) && !ids.has(item.id)) { documents.push(libraryEntry(item)); ids.add(item.id); continue; }
    if (!record(item) || typeof item.id !== 'string' || !item.id || typeof item.title !== 'string' || !record(item.letter)) { rejected.push(item); continue; }
    const seen = new Set();
    const revisions = (Array.isArray(item.revisions) ? item.revisions : []).filter(version => validVersion(version) && !seen.has(version.id) && seen.add(version.id)).slice(-HISTORY_LIMIT);
    const fixed = { ...item, id: ids.has(item.id) ? crypto.randomUUID() : item.id, revisions };
    if (!validFiling(fixed)) { fixed.filing = normalizeFiling(); delete fixed.filingUpdatedAt; }
    if (fixed.deletedAt !== undefined && !timestamp(fixed.deletedAt)) delete fixed.deletedAt;
    if (!validDocument(fixed)) { rejected.push(item); continue; }
    documents.push(libraryEntry(fixed)); ids.add(fixed.id); repaired++;
  }
  return { documents, rejected, repaired, unreadable: false };
}

export function importDocument(item, normalizeLetter = structuredClone) {
  const copy = createDocument(normalizeLetter(item.letter), item.title);
  copy.createdAt = item.createdAt;
  copy.updatedAt = item.updatedAt;
  copy.revisions = (item.revisions || []).map(version => ({ ...version, id: crypto.randomUUID(), letter: normalizeLetter(version.letter) }));
  copy.filing=normalizeFiling(item.filing);
  if(item.filingUpdatedAt)copy.filingUpdatedAt=item.filingUpdatedAt;
  if (item.deletedAt) copy.deletedAt = item.deletedAt;
  return copy;
}

export function parseWorkspaceArchive(text) {
  const archive = JSON.parse(text);
  if (!record(archive) || archive.kind !== 'din-brief-workspace' || ![1, 2, 3, 4].includes(archive.schemaVersion) || !Array.isArray(archive.documents) || !Array.isArray(archive.senderProfiles) || !Array.isArray(archive.recipients) || !Array.isArray(archive.snippets)) throw new Error('Unbekanntes Sicherungsformat.');
  const documents = readLibrary(JSON.stringify(archive.documents));
  if (documents.length !== archive.documents.length || new Set(documents.map(item => item.id)).size !== documents.length) throw new Error('Die Sicherung enthält ungültige Briefdaten oder Fassungen.');
  for(const item of documents)for(const letter of [item.letter,...item.revisions.map(version=>version.letter)])normalizeAddressFields(letter);
  for (const list of [archive.senderProfiles, archive.recipients, archive.snippets]) {
    if (list.some(item => !record(item) || typeof item.id !== 'string' || typeof item.name !== 'string' || Object.values(item).some(value => typeof value !== 'string'))) throw new Error('Die Sicherung enthält ungültige Adressbuch- oder Textbausteindaten.');
  }
  if (archive.snippets.some(item => typeof item.text !== 'string')) throw new Error('Die Sicherung enthält ungültige Textbausteine.');
  for(const entry of [...archive.senderProfiles,...archive.recipients])normalizeAddressFields(entry);
  if (archive.personalWords !== undefined && (!Array.isArray(archive.personalWords) || archive.personalWords.length > 5000 || archive.personalWords.some(word => typeof word !== 'string' || !/^[\p{L}\p{M}][\p{L}\p{M}’'\-]{0,63}$/u.test(word)))) throw new Error('Die Sicherung enthält ungültige eigene Wörter.');
  const letterheads=normalizeLetterheads(archive.letterheads||[]),assets=archive.assets||[];
  if(!Array.isArray(assets)||assets.length>5000||assets.some(asset=>!record(asset)||!assetIdValid(asset.id)||!Number.isInteger(asset.size)||asset.size<1||asset.size>ASSET_FILE_LIMIT||typeof asset.data!=='string')||new Set(assets.map(asset=>asset.id)).size!==assets.length)throw new Error('Die Sicherung enthält ungültige Dateien.');
  // Beim Sichern bereits fehlende oder bewusst weggelassene Dateien stehen in missingAssets.
  const missingAssets=archive.missingAssets??[];
  if(!Array.isArray(missingAssets)||missingAssets.length>5000||!missingAssets.every(assetIdValid))throw new Error('Die Sicherung enthält ungültige Angaben zu fehlenden Dateien.');
  const refs=workspaceAssetRefs(documents,letterheads),ids=new Set(assets.map(asset=>asset.id)),missing=new Set(missingAssets);
  if(refs.some(ref=>!ids.has(ref.id)&&!missing.has(ref.id)))throw new Error('In der Sicherung fehlen Dateien zu den Briefen oder Briefköpfen.');
  return { ...archive, documents, letterheads, assets, missingAssets:[...missing].filter(id=>!ids.has(id)), personalWords: [...new Set(archive.personalWords || [])] };
}
