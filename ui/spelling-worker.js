import { loadModule } from 'hunspell-asm';

let checker;
let factory,affPath,dicPath;
let ready;
let additions=new Set();
async function initialize() {
  if(!ready) ready=Promise.all([
    loadModule(),
    fetch(new URL('../assets/dictionaries/de.aff',import.meta.url)).then(readBytes),
    fetch(new URL('../assets/dictionaries/de.dic',import.meta.url)).then(readBytes),
  ]).then(([module,aff,dic])=>{factory=module;affPath=factory.mountBuffer(aff);dicPath=factory.mountBuffer(dic);checker=factory.create(affPath,dicPath);});
  return ready;
}
async function readBytes(response) {if(!response.ok) throw new Error('Wörterbuch nicht verfügbar.');return new Uint8Array(await response.arrayBuffer());}
function personal(words) {
  const incoming=new Set(words);
  if(incoming.size===additions.size&&[...incoming].every(word=>additions.has(word)))return;
  // Rebuild from the original dictionary so removing a personal word reliably
  // restores the original result, including compound-word rules.
  checker.dispose();checker=factory.create(affPath,dicPath);
  for(const word of incoming)if(!checker.spell(word))checker.addWord(word);
  additions=incoming;
}
let queue=Promise.resolve();
self.onmessage=({data})=>{
  queue=queue.then(async()=>{
    try {
      await initialize();personal(data.personal || []);
      const result=data.type==='suggest' ? checker.suggest(data.word).slice(0,5) : [...new Set(data.words || [])].filter(word=>!checker.spell(word));
      self.postMessage({id:data.id,result});
    }catch{self.postMessage({id:data.id,error:'Das deutsche Wörterbuch konnte nicht geöffnet werden. Bitte starte die App neu.'});}
  });
};
