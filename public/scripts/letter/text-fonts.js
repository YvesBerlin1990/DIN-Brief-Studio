import { TEXT_FONTS } from './letter-text.js';
const cache=new Map();
export function loadTextFontBytes(font='sans') {
  font=Object.hasOwn(TEXT_FONTS,font)?font:'sans';
  if(!cache.has(font)) {
    const prefix=TEXT_FONTS[font].file;
    cache.set(font,Promise.all(['400','600','400-italic','600-italic'].map(async face=>{
      const response=await fetch(new URL(`../../assets/fonts/${prefix}-${face}.ttf`,import.meta.url));
      if(!response.ok)throw new Error('Die Briefschrift konnte nicht geladen werden. Bitte starte die App neu.');
      return new Uint8Array(await response.arrayBuffer());
    })).then(([regular,semibold,italic,bolditalic])=>({regular,semibold,italic,bolditalic})));
    cache.get(font).catch(()=>cache.delete(font));
  }
  return cache.get(font);
}
