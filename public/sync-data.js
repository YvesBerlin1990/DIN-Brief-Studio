import {readLibrary} from './document-library.js';
import {normalizeLetterheads, workspaceAssetRefs} from './document-assets.js';
import {normalizeAddressFields} from './address-tools.js';
export const SYNC_KINDS = ['document', 'sender', 'recipient', 'snippet', 'letterhead', 'words'];
export const SYNC_CATEGORIES = {sender: 'contacts', recipient: 'contacts', snippet: 'snippets', letterhead: 'letterheads', words: 'words'};
export const PAYLOAD_LIMIT = 8 * 1024 * 1024;
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
export async function hashBytes(bytes) {return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');}
export async function contentHash(data) {return data === null ? '' : hashBytes(new TextEncoder().encode(canonicalJson(data)));}
export async function entityKey(kind, id) {
  if (!SYNC_KINDS.includes(kind) || typeof id !== 'string' || !id || id.length > 240) throw new Error('Ungültige Daten für den Abgleich.');
  return kind + '_' + await hashBytes(new TextEncoder().encode(id));
}
export function validateEntity(kind, value) {
  if (!SYNC_KINDS.includes(kind) || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Die übertragenen Daten sind ungültig.');
  if (kind === 'document') {
    const parsed = readLibrary(JSON.stringify([value]));
    if (parsed.length !== 1 || typeof value.id !== 'string' || value.id.length > 240 || value.title.length > 120) throw new Error('Der übertragene Brief ist ungültig.');
    for (const letter of [value.letter, ...(value.revisions || []).map(item => item.letter)]) normalizeAddressFields(letter);
    workspaceAssetRefs(parsed); return parsed[0];
  }
  if (kind === 'letterhead') return normalizeLetterheads([value])[0];
  if (kind === 'words') {
    if (value.id !== 'personal' || !Array.isArray(value.words) || value.words.length > 5000 || value.words.some(word => typeof word !== 'string' || !/^[\p{L}\p{M}][\p{L}\p{M}’'\-]{0,63}$/u.test(word))) throw new Error('Das übertragene Wörterbuch ist ungültig.');
    return {id: 'personal', words: [...new Set(value.words)]};
  }
  if (typeof value.id !== 'string' || !value.id || value.id.length > 240 || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 240 || Object.values(value).some(item => typeof item !== 'string')) throw new Error('Der übertragene Eintrag ist ungültig.');
  if (kind === 'sender' || kind === 'recipient') normalizeAddressFields(value);
  return structuredClone(value);
}
export function entityRefs(kind, data) {
  if (data === null) return [];
  if (kind === 'document') return workspaceAssetRefs([data]);
  if (kind === 'letterhead') return workspaceAssetRefs([], [data]);
  return [];
}
export function entityTitle(kind, data) {return kind === 'document' ? data?.title : kind === 'words' ? 'Eigenes Wörterbuch' : data?.name;}
export function newSyncState() {return {schemaVersion: 1, enabled: false, categories: {contacts: false, snippets: false, letterheads: false, words: false}, entries: {}, lastSync: ''};}
export function readSyncState(value) {
  try {
    const data = JSON.parse(value || 'null');
    if (!data || data.schemaVersion !== 1 || typeof data.enabled !== 'boolean' || typeof data.entries !== 'object' || Array.isArray(data.entries)) return newSyncState();
    const state = newSyncState(); state.enabled = data.enabled; state.lastSync = typeof data.lastSync === 'string' ? data.lastSync : '';
    for (const key of Object.keys(state.categories)) state.categories[key] = data.categories?.[key] === true;
    for (const [key, item] of Object.entries(data.entries)) {
      if (!/^(document|sender|recipient|snippet|letterhead|words)_[a-f0-9]{64}$/.test(key) || !SYNC_KINDS.includes(item?.kind) || typeof item.id !== 'string' || typeof item.enabled !== 'boolean') throw new Error('Ungültige Abgleichdaten.');
      state.entries[key] = {...item};
    }
    return state;
  } catch {return newSyncState();}
}
