import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
const root = new URL('../', import.meta.url);
function crc32(bytes) { let crc=0xffffffff; for(const byte of bytes){crc^=byte; for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);} return (crc^0xffffffff)>>>0; }
function chunk(name, data) { const type=Buffer.from(name), size=Buffer.alloc(4), checksum=Buffer.alloc(4);size.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(Buffer.concat([type,data]))); return Buffer.concat([size,type,data,checksum]); }
function image(size) {
  const rows=Buffer.alloc((size*4+1)*size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const u=(x+.5)*512/size,v=(y+.5)*512/size;
    const dx=Math.max(100-u,0,u-412),dy=Math.max(100-v,0,v-412);
    let color=dx*dx+dy*dy<=84*84 ? [82,109,178,255] : [0,0,0,0];
    if(u>145&&u<367&&v>99&&v<413&&!(u>300&&v<166&&u-300>v-99)) color=[255,255,255,255];
    if(u>=300&&u<367&&v>=99&&v<166&&u-300<=v-99)color=[214,224,248,255];
    if(u>185&&u<325&&((v>232&&v<248)||(v>282&&v<298)||(v>332&&v<348)))color=[104,128,189,255];
    const offset=y*(size*4+1)+1+x*4; rows.set(color,offset);
  }
  const header=Buffer.alloc(13); header.writeUInt32BE(size,0); header.writeUInt32BE(size,4);header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
await mkdir(new URL('build/',root),{recursive:true});
for(const size of [192,512])await writeFile(new URL(`public/app-icon-${size}.png`,root),image(size));
const png=image(256),icon=Buffer.alloc(22); icon.writeUInt16LE(1,2); icon.writeUInt16LE(1,4);icon.writeUInt16LE(1,10);icon.writeUInt16LE(32,12);icon.writeUInt32LE(png.length,14);icon.writeUInt32LE(22,18);
await writeFile(new URL('build/icon.ico',root),Buffer.concat([icon,png]));
await writeFile(new URL('public/favicon.svg',root), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="12" fill="#526db2"/><path d="M19 13h19l8 8v31H19z" fill="#fff"/><path d="M38 13v8h8" fill="#d6e0f8"/><path d="M24 30h16M24 36h16M24 42h16" stroke="#6880bd" stroke-width="2.5"/></svg>\n');
console.log('Blaue Windows- und App-Symbole erstellt.');
