import { wordMatches } from '../letter/letter-text.js';

export function normalizePersonalWords(value) {
  return Array.isArray(value) ? [...new Set(value.filter(word=>typeof word==='string' && /^[\p{L}\p{M}][\p{L}\p{M}’'\-]{0,63}$/u.test(word)))].slice(0,5000) : [];
}

export function createSpellingTools({editor,getFields,getDocumentId,onPersonalWordsChange}) {
  const panel=document.getElementById('spellingPanel');
  const status=document.getElementById('spellingStatus');
  const correction=document.getElementById('spellingCorrection');
  const wordLabel=document.getElementById('spellingWord');
  const fieldLabel=document.getElementById('spellingField');
  const replacement=document.getElementById('spellingReplacement');
  const suggestions=document.getElementById('spellingSuggestions');
  const personalList=document.getElementById('personalWordsList');
  const opener=document.getElementById('checkSpelling');
  let worker,requestId=0,generation=0,timer,currentIndex=0,currentDocumentId;
  let issues=[],personal=[],ignored=new Set();
  const pending=new Map();
  function request(type,data={}) {
    if(!worker) {
      worker=new Worker(new URL('../../vendor/spelling-worker.js',import.meta.url),{type:'module'});
      worker.onmessage=({data})=>{
        const item=pending.get(data.id);if(!item)return;
        clearTimeout(item.timer);pending.delete(data.id);
        if(data.error)item.reject(new Error(data.error));else item.resolve(data.result);
      };
      worker.onerror=()=>{
        for(const item of pending.values()){clearTimeout(item.timer);item.reject(new Error('Die Rechtschreibprüfung konnte nicht gestartet werden. Bitte starte die App neu.'));}
        pending.clear();worker.terminate();worker=null;
      };
    }
    const id=++requestId;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error('Die Rechtschreibprüfung braucht zu lange. Bitte prüfe den Brief erneut.'));},20000);
      pending.set(id,{resolve,reject,timer});worker.postMessage({id,type,personal,...data});
    });
  }
  function getIssues() {
    const result=editor.words().map(match=>({...match,field:'bodyText',label:'Brieftext'}));
    for(const field of getFields()) result.push(...wordMatches(field.element.value).map(match=>({...match,field:field.id,label:field.label})));
    return result;
  }
  async function scan(show=false) {
    clearTimeout(timer);
    if(show){panel.hidden=false;opener.setAttribute('aria-expanded','true');}
    const id=getDocumentId();if(id!==currentDocumentId){currentDocumentId=id;ignored=new Set();}
    const revision=++generation;
    const matches=getIssues();
    if(!matches.length){issues=[];editor.highlight([]);opener.removeAttribute('aria-busy');status.textContent='Trage zuerst einen Brieftext ein.';correction.hidden=true;return;}
    if(!panel.hidden){status.textContent='Rechtschreibung wird geprüft …';correction.hidden=true;}
    opener.setAttribute('aria-busy','true');
    try {
      const incorrect=new Set(await request('check',{words:matches.map(match=>match.word)}));
      if(revision!==generation)return;
      issues=matches.filter(match=>incorrect.has(match.word) && !ignored.has(match.word));
      editor.highlight(issues.filter(issue=>issue.field==='bodyText'));
      currentIndex=Math.min(currentIndex,Math.max(0,issues.length-1));
      status.textContent=issues.length?`${issues.length} mögliche${issues.length===1?'r':''} Rechtschreibfehler`:'Keine möglichen Rechtschreibfehler gefunden.';
      await showIssue();
    }catch(error){if(revision===generation){status.textContent=error.message;correction.hidden=true;}}
    finally{if(revision===generation)opener.removeAttribute('aria-busy');}
  }
  async function showIssue() {
    const issue=issues[currentIndex];
    correction.hidden=!issue || panel.hidden;
    if(!issue || panel.hidden)return;
    wordLabel.textContent=issue.word;
    fieldLabel.textContent=`${issue.label} · Fundstelle ${currentIndex+1} von ${issues.length}`;
    replacement.value=issue.word;suggestions.replaceChildren();
    document.getElementById('spellingPrevious').disabled=currentIndex===0;
    document.getElementById('spellingNext').disabled=currentIndex===issues.length-1;
    try {
      const words=await request('suggest',{word:issue.word});
      if(issues[currentIndex]!==issue || panel.hidden)return;
      if(!words.length){const text=document.createElement('p');text.className='form-help';text.textContent='Kein Vorschlag gefunden. Du kannst die richtige Schreibweise selbst eintragen.';suggestions.append(text);}
      for(const word of words){const button=document.createElement('button');button.type='button';button.className='ghost-btn';button.textContent=word;button.addEventListener('click',()=>replace(word));suggestions.append(button);}
    }catch(error){if(issues[currentIndex]===issue)status.textContent=error.message;}
  }
  function replace(text=replacement.value,all=false) {
    const issue=issues[currentIndex];text=text.trim();if(!issue || !text)return;
    const selected=all?issues.filter(item=>item.word===issue.word):[issue];
    const body=selected.filter(item=>item.field==='bodyText').sort((a,b)=>b.from-a.from);
    body.forEach(item=>editor.replaceWord(item,text));
    for(const field of getFields()) {
      const changes=selected.filter(item=>item.field===field.id).sort((a,b)=>b.from-a.from);
      let value=field.element.value;
      for(const item of changes) if(value.slice(item.from,item.to)===item.word)value=value.slice(0,item.from)+text+value.slice(item.to);
      if(value!==field.element.value){field.element.value=value;field.element.dispatchEvent(new Event('input',{bubbles:true}));}
    }
    void scan();
  }
  function renderPersonal() {
    personalList.replaceChildren();
    if(!personal.length){const p=document.createElement('p');p.className='form-help';p.textContent='Du hast noch keine eigenen Wörter gespeichert.';personalList.append(p);}
    for(const word of [...personal].sort((a,b)=>a.localeCompare(b,'de'))) {
      const row=document.createElement('div');row.className='personal-word-row';
      const label=document.createElement('span');label.textContent=word;
      const remove=document.createElement('button');remove.type='button';remove.className='ghost-btn';remove.textContent='Entfernen';remove.setAttribute('aria-label',`„${word}“ aus dem Wörterbuch entfernen`);
      remove.addEventListener('click',()=>{personal=personal.filter(item=>item!==word);onPersonalWordsChange([...personal]);renderPersonal();void scan();});
      row.append(label,remove);personalList.append(row);
    }
  }
  opener.addEventListener('click',()=>{void scan(true);});
  document.getElementById('closeSpelling').addEventListener('click',()=>{panel.hidden=true;opener.setAttribute('aria-expanded','false');opener.focus();});
  document.getElementById('spellingReplace').addEventListener('click',()=>replace());
  document.getElementById('spellingReplaceAll').addEventListener('click',()=>replace(replacement.value,true));
  document.getElementById('spellingIgnore').addEventListener('click',()=>{if(issues[currentIndex])ignored.add(issues[currentIndex].word);void scan();});
  document.getElementById('spellingRemember').addEventListener('click',()=>{
    if(!issues[currentIndex])return;
    personal=normalizePersonalWords([...personal,issues[currentIndex].word]);onPersonalWordsChange([...personal]);renderPersonal();void scan();
  });
  document.getElementById('spellingPrevious').addEventListener('click',()=>{currentIndex=Math.max(0,currentIndex-1);void showIssue();});
  document.getElementById('spellingNext').addEventListener('click',()=>{currentIndex=Math.min(issues.length-1,currentIndex+1);void showIssue();});
  replacement.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();replace();}});
  renderPersonal();
  return {
    schedule(){generation++;clearTimeout(timer);timer=setTimeout(()=>{void scan();},650);},
    setPersonalWords(words){personal=normalizePersonalWords(words);renderPersonal();this.schedule();},
    openWord(from){const index=issues.findIndex(issue=>issue.field==='bodyText'&&issue.from===from);if(index>=0){currentIndex=index;panel.hidden=false;opener.setAttribute('aria-expanded','true');void showIssue();panel.scrollIntoView({block:'nearest',behavior:'smooth'});}},
  };
}
