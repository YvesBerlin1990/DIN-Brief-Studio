import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
let count = 0;
async function check(folder) {
  for (const item of await readdir(folder, { withFileTypes: true })) {
    if (item.name === 'vendor') continue;
    const filename = join(folder, item.name);
    if (item.isDirectory()) await check(filename);
    else if (/\.(mjs|cjs|js)$/.test(item.name)) {
      const result = spawnSync(process.execPath, ['--check', filename], { encoding: 'utf8' });
      if (result.status !== 0) { process.stderr.write(result.stderr); process.exit(1); }
      count++;
    }
  }
}
await check('public'); await check('desktop'); await check('tools'); await check('ui');
const server = spawnSync(process.execPath, ['--check', 'server.mjs'], { encoding: 'utf8' });
if (server.status !== 0) { process.stderr.write(server.stderr); process.exit(1); }
console.log(`${count + 1} JavaScript-Dateien auf Syntax geprüft.`);
