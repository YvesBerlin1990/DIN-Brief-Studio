import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const project=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const nanoid=JSON.parse(await readFile(resolve(project,'node_modules/nanoid/package.json'),'utf8'));
if(nanoid.version!=='3.3.18')throw new Error('Die festgelegte sichere Nanoid-Version fehlt. Bitte npm ci ausführen.');
// The legacy Hunspell bindings call Nanoid's old CommonJS function export.
// Keep their behaviour while using the patched Nanoid 3 named export in Node and browsers.
const modules=[['hunspell-asm','4.0.2','hunspellLoader.js'],['emscripten-wasm-loader','3.0.3','path/mountBuffer.js']];
let changed=0;
for(const [name,version,file] of modules){
  const base=resolve(project,'node_modules',name),metadata=JSON.parse(await readFile(resolve(base,'package.json'),'utf8'));
  if(metadata.version!==version)throw new Error('Kompatibilitätsanpassung für '+name+' muss nach dem Versionswechsel geprüft werden.');
  for(const kind of ['cjs','esm']){
    const filename=resolve(base,'dist',kind,file),source=await readFile(filename,'utf8');
    const before=kind==='cjs'?'const nanoid = require("nanoid");':"import * as nanoid from 'nanoid';";
    const after=kind==='cjs'?'const { nanoid } = require("nanoid");':"import { nanoid } from 'nanoid';";
    if(source.includes(before)){await writeFile(filename,source.replace(before,after));changed++;}
    else if(!source.includes(after))throw new Error('Unerwarteter Import in '+name+'/'+kind+'.');
  }
}
console.log('Hunspell für Nanoid 3 vorbereitet ('+changed+' Importanpassungen).');
