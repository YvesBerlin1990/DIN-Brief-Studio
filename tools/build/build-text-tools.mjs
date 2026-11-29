import { build } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

await mkdir('public/assets/dictionaries',{recursive:true});
const require=createRequire(import.meta.url);
const dictionary=dirname(require.resolve('dictionary-de'));
const prepared=await Promise.all([
  copyFile(join(dictionary,'index.aff'),'public/assets/dictionaries/de.aff'),
  copyFile(join(dictionary,'index.dic'),'public/assets/dictionaries/de.dic'),
  copyFile(join(dictionary,'license'),'public/assets/dictionaries/LICENSE.txt'),
  build({entryPoints:['ui/editor-entry.js'],outfile:'public/vendor/prosemirror.js',bundle:true,format:'esm',platform:'browser',target:'chrome130',minify:true,legalComments:'eof',metafile:true}),
  build({entryPoints:['ui/spelling-worker.js'],outfile:'public/vendor/spelling-worker.js',bundle:true,format:'esm',platform:'browser',mainFields:['browser','main','module'],target:'chrome130',minify:true,legalComments:'eof',metafile:true}),
]);
const packages=new Set();
for(const result of prepared)for(const input of Object.keys(result?.metafile?.inputs||{})){
  const normalized=input.replaceAll('\\','/'),offset=normalized.lastIndexOf('node_modules/');
  if(offset<0)continue;
  const remainder=normalized.slice(offset+13),name=remainder.split('/').slice(0,remainder.startsWith('@')?2:1).join('/');
  packages.add(normalized.slice(0,offset+13)+name);
}
await mkdir('public/vendor/licenses',{recursive:true});
const licenseFiles=new Set(['Hunspell.txt']);
for(const folder of packages) {
  const metadata=JSON.parse(await readFile(join(folder,'package.json'),'utf8'));
  const candidates=await readdir(folder),filename=candidates.find(name=>/^licen[sc]e(?:\.(?:md|txt))?$/i.test(name));
  const license=await readFile(filename?join(folder,filename):`ui/licenses/${metadata.name.replaceAll('/','-')}-LICENSE.txt`,'utf8');
  const name=`${metadata.name.replaceAll('/','-')}-${metadata.version}.txt`;
  licenseFiles.add(name);
  await writeFile(`public/vendor/licenses/${name}`,`${metadata.name} ${metadata.version}\n${metadata.repository?.url || metadata.homepage || ''}\n\n${license}`);
}
for(const name of await readdir('ui/licenses')) {
  licenseFiles.add(name);
  await copyFile(join('ui/licenses',name),join('public/vendor/licenses',name));
}
// Der Ausgabeordner enthält ausschließlich erzeugte Kopien. Zusätzliche
// Quelltexte gehören nach ui/licenses, damit jeder Build sie mitnimmt.
for(const entry of await readdir('public/vendor/licenses',{withFileTypes:true})) {
  if(entry.isFile() && entry.name.endsWith('.txt') && !licenseFiles.has(entry.name)) {
    await unlink(join('public/vendor/licenses',entry.name));
    console.log(`Veraltete Lizenzkopie entfernt: ${entry.name}`);
  }
}
await writeFile('public/vendor/licenses/Hunspell.txt',`Hunspell 1.6.2 is available under the LGPL, GPL or MPL tri-license. This distribution uses the MPL 1.1 option.\nUnmodified Hunspell source: https://github.com/hunspell/hunspell/tree/v1.6.2\nWASM build source: https://github.com/kwonoj/docker-hunspell-wasm/tree/fc6a952\nBindings: hunspell-asm 4.0.2, https://registry.npmjs.org/hunspell-asm/-/hunspell-asm-4.0.2.tgz\n\nThe German dictionary is distributed separately in its original editable .aff and .dic source format under the GPL-3.0 option. Its copyright notice and the full GPL-3.0 license are included alongside those files.\n`);
const noticePath='public/vendor/NOTICE.md';
const original=(await readFile(noticePath,'utf8')).split('\n## Textgestaltung und Rechtschreibung')[0].trimEnd();
await writeFile(noticePath,`${original}\n\n## Textgestaltung und Rechtschreibung\n\nProseMirror und die JavaScript-Bindings von Hunspell stehen unter MIT-Lizenzen; die vollständigen Hinweise aller eingebundenen Module liegen im Ordner licenses. Der Hunspell-Kern wird unter MPL 1.1 verwendet. Das deutsche Wörterbuch (igerman98, Björn Jacke) wird mit seinen unveränderten Quelldateien und der GPL-3.0-Lizenz unter assets/dictionaries ausgeliefert. Source Sans 3 und Source Serif 4 von Adobe sowie Fraunces werden unter der SIL Open Font License ausgeliefert; die Lizenztexte liegen unter assets/fonts.\n`);
console.log('Texteditor und deutsches Offline-Wörterbuch vorbereitet.');
