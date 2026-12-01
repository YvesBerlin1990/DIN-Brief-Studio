import { build } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

await mkdir('src/renderer/assets/dictionaries',{recursive:true});
const require=createRequire(import.meta.url);
const dictionary=dirname(require.resolve('dictionary-de'));
const prepared=await Promise.all([
  copyFile(join(dictionary,'index.aff'),'src/renderer/assets/dictionaries/de.aff'),
  copyFile(join(dictionary,'index.dic'),'src/renderer/assets/dictionaries/de.dic'),
  copyFile(join(dictionary,'license'),'src/renderer/assets/dictionaries/LICENSE.txt'),
  build({entryPoints:['tools/build/bundles/editor-entry.js'],outfile:'src/renderer/vendor/prosemirror.js',bundle:true,format:'esm',platform:'browser',target:'chrome130',minify:true,legalComments:'eof',metafile:true}),
  build({entryPoints:['tools/build/bundles/spelling-worker.js'],outfile:'src/renderer/vendor/spelling-worker.js',bundle:true,format:'esm',platform:'browser',mainFields:['browser','main','module'],target:'chrome130',minify:true,legalComments:'eof',metafile:true}),
]);
const packages=new Set();
for(const result of prepared)for(const input of Object.keys(result?.metafile?.inputs||{})){
  const normalized=input.replaceAll('\\','/'),offset=normalized.lastIndexOf('node_modules/');
  if(offset<0)continue;
  const remainder=normalized.slice(offset+13),name=remainder.split('/').slice(0,remainder.startsWith('@')?2:1).join('/');
  packages.add(normalized.slice(0,offset+13)+name);
}
await mkdir('src/renderer/vendor/licenses',{recursive:true});
const licenseFiles=new Set(['Hunspell.txt']);
// Zusätzliche Lizenzhinweise, die nicht in der Lizenzdatei des Pakets stehen,
// sondern nur im Kopf der Quelldateien (pako enthält eine zlib-Portierung).
const sourceNotices={pako:{file:'lib/zlib/deflate.js',title:'Zlib license (zlib port in lib/zlib, as stated in the source files):'}};
async function copyPackageLicense(folder) {
  const metadata=JSON.parse(await readFile(join(folder,'package.json'),'utf8'));
  const candidates=await readdir(folder),filename=candidates.find(name=>/^licen[sc]e(?:\.(?:md|txt))?$/i.test(name));
  // Pakete ohne eigene Lizenzdatei bekommen einen Ersatztext aus tools/build/bundles/licenses/ersatz.
  let license=await readFile(filename?join(folder,filename):`tools/build/bundles/licenses/ersatz/${metadata.name.replaceAll('/','-')}-LICENSE.txt`,'utf8');
  const extra=sourceNotices[metadata.name];
  if(extra) {
    const lines=(await readFile(join(folder,extra.file),'utf8')).split(/\r?\n/),block=[];
    let index=0;
    while(index<lines.length && (!lines[index].trim() || lines[index].includes('use strict'))) index++;
    while(index<lines.length && lines[index].startsWith('//')) block.push(lines[index++].replace(/^\/\/ ?/,''));
    const header=block.join('\n').trim();
    if(!header.includes('Permission is granted')) throw new Error(`Lizenzhinweis in ${metadata.name}/${extra.file} nicht gefunden.`);
    license=`${license.trimEnd()}\n\n${extra.title}\n\n${header}\n`;
  }
  const name=`${metadata.name.replaceAll('/','-')}-${metadata.version}.txt`;
  licenseFiles.add(name);
  // Einheitlich LF, damit ein erneuter Build keine Zeilenende-Änderungen erzeugt.
  await writeFile(`src/renderer/vendor/licenses/${name}`,`${metadata.name} ${metadata.version}\n${metadata.repository?.url || metadata.homepage || ''}\n\n${license}`.replace(/\r\n?/g,'\n'));
  return metadata;
}
for(const folder of packages) await copyPackageLicense(folder);
// Laufzeit-Abhängigkeiten (pdf-lib, fontkit, electron-updater samt aller
// Unterabhängigkeiten) werden mit der App ausgeliefert. Gesucht wird wie bei
// Node: vom Ordner des abhängigen Pakets aufwärts bis zum Projektordner.
const projectRoot=resolve('.');
const findPackage=(name,from)=>{
  for(let dir=from;;dir=dirname(dir)) {
    const candidate=join(dir,'node_modules',name);
    if(existsSync(join(candidate,'package.json'))) return candidate;
    if(dir===projectRoot||dirname(dir)===dir) throw new Error(`Laufzeitpaket ${name} wurde nicht gefunden. Bitte „npm ci“ ausführen.`);
  }
};
const runtime=new Set(),pending=Object.keys(JSON.parse(await readFile('package.json','utf8')).dependencies||{}).map(name=>findPackage(name,projectRoot));
while(pending.length) {
  const folder=pending.shift();
  if(runtime.has(folder)) continue;
  runtime.add(folder);
  const metadata=await copyPackageLicense(folder);
  for(const name of Object.keys(metadata.dependencies||{})) pending.push(findPackage(name,folder));
}
for(const entry of await readdir('tools/build/bundles/licenses',{withFileTypes:true})) {
  if(!entry.isFile()) continue;
  licenseFiles.add(entry.name);
  await copyFile(join('tools/build/bundles/licenses',entry.name),join('src/renderer/vendor/licenses',entry.name));
}
// Der Ausgabeordner enthält ausschließlich erzeugte Kopien. Zusätzliche
// Quelltexte gehören nach tools/build/bundles/licenses, damit jeder Build sie mitnimmt.
for(const entry of await readdir('src/renderer/vendor/licenses',{withFileTypes:true})) {
  if(entry.isFile() && entry.name.endsWith('.txt') && !licenseFiles.has(entry.name)) {
    await unlink(join('src/renderer/vendor/licenses',entry.name));
    console.log(`Veraltete Lizenzkopie entfernt: ${entry.name}`);
  }
}
await writeFile('src/renderer/vendor/licenses/Hunspell.txt',`Hunspell 1.6.2 is available under the LGPL, GPL or MPL tri-license. This distribution uses the MPL 1.1 option; the MPL 1.1 text is included as hunspell-COPYING.MPL.txt (taken from the Hunspell sources).\nUnmodified Hunspell source: https://github.com/hunspell/hunspell/tree/v1.6.2\nWASM build source: https://github.com/kwonoj/docker-hunspell-wasm/tree/fc6a952\nBindings: hunspell-asm 4.0.2, https://registry.npmjs.org/hunspell-asm/-/hunspell-asm-4.0.2.tgz\n\nThe German dictionary is distributed separately in its original editable .aff and .dic source format under the GPL-3.0 option. Its copyright notice and the full GPL-3.0 license are included alongside those files.\n`);
const noticePath='src/renderer/vendor/NOTICE.md';
const original=(await readFile(noticePath,'utf8')).split('\n## Textgestaltung und Rechtschreibung')[0].trimEnd();
await writeFile(noticePath,`${original}

## Textgestaltung und Rechtschreibung

ProseMirror und die JavaScript-Bindings von Hunspell stehen unter MIT-Lizenzen. Der Hunspell-Kern wird unter MPL 1.1 verwendet (Hunspell.txt und hunspell-COPYING.MPL.txt). Das deutsche Wörterbuch (igerman98, Björn Jacke) wird mit seinen unveränderten Quelldateien und der GPL-3.0-Lizenz ausgeliefert. Source Sans 3 und Source Serif 4 von Adobe sowie Fraunces werden unter der SIL Open Font License ausgeliefert.

## Automatische Updates

electron-updater ${JSON.parse(await readFile('node_modules/electron-updater/package.json','utf8')).version} (MIT-Lizenz) und seine mitgelieferten Abhängigkeiten stehen unter MIT-, ISC-, BlueOak-1.0.0- und Python-2.0-Lizenzen; jede Lizenzdatei liegt einzeln bei.

## Wo die Lizenztexte liegen

| Inhalt | Installierte App (Hilfe → Lizenzen anzeigen) | Quellcode |
| --- | --- | --- |
| Diese Hinweise | Lizenzen/Hinweise.md | src/renderer/vendor/NOTICE.md |
| Programmbibliotheken, je Paket als Name-Version.txt | Lizenzen/Programme | src/renderer/vendor/licenses |
| Deutsches Wörterbuch mit Quelldateien und GPL-3.0 | Lizenzen/Woerterbuch | src/renderer/assets/dictionaries |
| Schriften (SIL Open Font License) | Lizenzen/Schriften | src/renderer/assets/fonts |
| Electron und Chromium | LICENSE.electron.txt und LICENSES.chromium.html im Programmordner | im npm-Paket electron |
`);
console.log('Texteditor und deutsches Offline-Wörterbuch vorbereitet.');
