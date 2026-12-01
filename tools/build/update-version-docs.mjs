// Übernimmt die Version aus package.json in Badge und README.
// Läuft automatisch bei `npm version …` (npm-Skript „version“), damit beides nicht veraltet.
import { readFile, writeFile } from 'node:fs/promises';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const label = 'Version', left = 63, right = Math.max(40, Math.round(version.length * 10.5)), width = left + right;
await writeFile('docs/badges/version.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="24" role="img" aria-label="${label}: ${version}"><title>${label}: ${version}</title><defs><clipPath id="badge"><rect width="${width}" height="24" rx="4"/></clipPath></defs><g clip-path="url(#badge)"><rect width="${width}" height="24" fill="#182f58"/><rect x="${left}" width="${right}" height="24" fill="#c8893a"/></g><g fill="#fff" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="12"><text x="${left / 2}" y="16">${label}</text><text x="${left + right / 2}" y="16">${version}</text></g></svg>\n`);
const readme = await readFile('README.md', 'utf8');
const updated = readme.replace(/(<img src="docs\/badges\/version\.svg" alt="Version )[^"]+(")/, `$1${version}$2`);
if (updated === readme && !readme.includes(`alt="Version ${version}"`)) throw new Error('Versionsangabe in der README nicht gefunden.');
await writeFile('README.md', updated);
console.log(`Version ${version} in Badge und README übernommen.`);
