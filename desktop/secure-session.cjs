const fs = require('node:fs/promises');
const path = require('node:path');
function createSessionStorage(directory, safeStorage) {
  const filename = path.join(directory, 'anmeldung.geschuetzt');
  let pending=Promise.resolve();
  return {
    async load() {
      await pending.catch(()=>{});
      try {
        const encrypted = await fs.readFile(filename);
        const decrypted = await safeStorage.decryptStringAsync(encrypted);
        return JSON.parse(decrypted.result);
      } catch {return null;}
    },
    save(input) {
      const value=structuredClone(input);
      const writing=pending.catch(()=>{}).then(async()=>{
      if (value === null) {await fs.rm(filename, {force: true}); return;}
      if (!value || typeof value.uid !== 'string' || typeof value.idToken !== 'string' || typeof value.refreshToken !== 'string' || JSON.stringify(value).length > 20000) throw new Error('Ungültige Anmeldung.');
      if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Die geschützte Anmeldung ist unter Windows nicht verfügbar.');
      const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(value));
      await fs.writeFile(filename + '.tmp', encrypted);
      await fs.rename(filename + '.tmp', filename);
      });
      pending=writing;return writing;
    },
  };
}
module.exports = {createSessionStorage};
