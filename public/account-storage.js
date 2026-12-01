// Briefe und Sammlungen werden je Arbeitsbereich gespeichert. Die App nutzt nur noch den lokalen
// Arbeitsbereich „local“; ältere Versionen konnten zusätzlich Bereiche früherer Konten anlegen.
export function accountStorageKey(baseKey, userId) {
  if (!baseKey || !userId) throw new TypeError("Speicherschlüssel und Benutzer-ID werden benötigt.");
  return `${baseKey}.account.${userId}`;
}

export function migrateLegacyAccountStorage(storage, userId, options) {
  const { markerKey, legacyKeys } = options;
  if (storage.getItem(markerKey)) return false;

  for (const { baseKey, aliases = [] } of legacyKeys) {
    const targetKey = accountStorageKey(baseKey, userId);
    if (storage.getItem(targetKey)) continue;
    const legacyValue = [baseKey, ...aliases].map((key) => storage.getItem(key)).find(Boolean);
    if (legacyValue) storage.setItem(targetKey, legacyValue);
  }

  for (const { baseKey, aliases = [] } of legacyKeys) {
    [baseKey, ...aliases].forEach((key) => storage.removeItem(key));
  }
  storage.setItem(markerKey, JSON.stringify({ userId, migratedAt: new Date().toISOString() }));
  return true;
}

// Gleiche Inhalte unabhängig von der Reihenfolge der Eigenschaften erkennen.
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}

// Anmeldedaten und Abgleichstände des entfernten Online-Kontos. Briefe sind darin nicht enthalten.
const RETIRED_CLOUD_KEYS = ['din-brief-studio.cloudSession.v1', 'din-brief-studio.authSession.v1', 'din-brief-studio.syncDevice.v1'];
const RETIRED_CLOUD_PREFIX = 'din-brief-studio.sync.v1.';
export function removeRetiredCloudEntries(storage) {
  const keys = (storage.keys?.() || []).filter(key => RETIRED_CLOUD_KEYS.includes(key) || key.startsWith(RETIRED_CLOUD_PREFIX));
  for (const key of keys) storage.removeItem(key);
  return keys.length;
}
