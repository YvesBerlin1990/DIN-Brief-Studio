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
