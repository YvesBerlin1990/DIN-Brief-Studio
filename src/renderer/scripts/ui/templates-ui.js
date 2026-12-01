import {fillTemplateFields} from '../letter/template-fields.js';
import {normalizeLetterhead,letterheadLayout} from '../library/document-assets.js';

export function createTemplatesPage({getData,getScope,getTarget,confirm,onUse,onBack,saveSnippets,saveHeads,store,inspectImage,openSource}) {
  const el=id=>document.getElementById(id);
  let tab='letters',selection='',baseline='',busy=false,epoch=0,scope=getScope();
  let snippet={id:'',name:'',text:'',suggested:false},head={id:'',name:'',letterhead:normalizeLetterhead()};
  const snapshot=()=>JSON.stringify(tab==='snippets'?{name:el('snippetName').value,text:el('snippetText').value}:tab==='letterheads'?readHead():null);
  const dirty=()=>tab!=='letters'&&snapshot()!==baseline;
  const report=(text,error=false)=>{el('templatesError').hidden=!error;el('templatesStatus').hidden=error||!text;el(error?'templatesError':'templatesStatus').textContent=text;};
  const clean=()=>{baseline=snapshot();updateDirty();};
  function updateDirty(){el('snippetDirty').hidden=tab!=='snippets'||!dirty();el('letterheadDirty').hidden=tab!=='letterheads'||!dirty();}
  async function mayLeave(){
    if(busy){report('Das Logo wird noch vorbereitet. Bitte kurz warten.',true);return false;}
    if(!dirty())return true;
    const yes=await confirm({title:'Änderungen verwerfen?',message:'Die Änderungen an dieser Vorlage sind noch nicht gespeichert. Möchtest du sie verwerfen?',acceptLabel:'Änderungen verwerfen'});
    if(yes){select(selection);report('Änderungen verworfen.');}return yes;
  }
  const action=handler=>async event=>{try{await handler(event);}catch(error){report(error.message||'Die Änderung konnte nicht übernommen werden.',true);}};
  function entries(){
    const data=getData();
    if(tab==='letters')return Object.entries(data.presentation).map(([id,[name,description]])=>({id,name,description,category:data.categories[id]}));
    if(tab==='snippets')return [...data.snippets.map(item=>({...item,text:String(item.text??''),description:String(item.text??'').slice(0,100),group:'Eigene Textbausteine'})),...data.suggestions.map((item,index)=>({id:'suggestion:'+index,name:item[0],text:item[1],description:item[1].slice(0,100),suggested:true,group:'Passende Textvorschläge'}))];
    return data.heads.map(item=>({...item,description:item.letterhead.title||item.letterhead.contact||'Eigener Briefkopf'}));
  }
  function renderList(){
    const query=el('templateSearch').value.toLocaleLowerCase('de-DE').trim(),category=el('templateCategory').value;
    const all=entries(),visible=all.filter(item=>(tab!=='letters'||!category||item.category===category)&&(!query||[item.name,item.description,item.text,item.category,item.letterhead?.title,item.letterhead?.contact].filter(Boolean).join(' ').toLocaleLowerCase('de-DE').includes(query)));
    const one=visible.length===1;el('templateListCount').textContent=visible.length+' '+(tab==='letters'?(one?'Briefvorlage':'Briefvorlagen'):tab==='snippets'?(one?'Text':'Texte'):(one?'Briefkopf':'Briefköpfe'));
    el('templateListEmpty').hidden=visible.length>0;el('templateListEmpty').textContent=all.length?'Keine passenden Vorlagen gefunden.':tab==='letterheads'?'Noch keine Briefköpfe gespeichert.':'Noch keine eigenen Vorlagen gespeichert.';
    const list=el('templateList'),focused=document.activeElement?.dataset.templateEntry;list.replaceChildren();let group='';
    for(const item of visible){
      if(item.group&&item.group!==group){group=item.group;const title=document.createElement('h3');title.className='template-list-heading';title.textContent=group;list.append(title);}
      const button=document.createElement('button');button.type='button';button.dataset.templateEntry=item.id;button.setAttribute('aria-pressed',String(item.id===selection));
      if(tab==='letters')button.dataset.templateCard=item.id;
      const title=document.createElement('strong'),description=document.createElement('span');title.textContent=item.name;description.textContent=item.description;button.append(title,description);
      button.addEventListener('click',action(async()=>{if(item.id===selection)return;if(!await mayLeave())return;select(item.id);report('');}));list.append(button);
      if(item.id===focused)button.focus({preventScroll:true});
    }
    const selected=[...list.querySelectorAll('button')].find(button=>button.dataset.templateEntry===selection);
    if(selected){const bounds=list.getBoundingClientRect(),row=selected.getBoundingClientRect();if(row.top<bounds.top)list.scrollTop+=row.top-bounds.top;else if(row.bottom>bounds.bottom)list.scrollTop+=row.bottom-bounds.bottom;}
  }
  function select(id){
    selection=id;const item=entries().find(item=>item.id===id);
    if(tab==='letters'){
      const data=getData(),key=item?.id||Object.keys(data.templates)[0];selection=key;
      el('letterTemplateTitle').textContent=data.presentation[key][0];el('letterTemplateDescription').textContent=data.presentation[key][1];
      const source=getTarget()?.letter||{},filled=fillTemplateFields(data.templates[key],source);
      el('templateFieldChoice').hidden=!filled.changes.length;
      el('templateFieldSummary').textContent=[...new Set(filled.changes.map(change=>change.label))].join(', ');
      const letter=el('useTemplateFields').checked?filled.letter:data.templates[key];for(const [name,field] of [['Subject','subject'],['Salutation','salutation'],['Body','bodyText'],['Closing','closing']])el('templatePreview'+name).textContent=letter[field];
      const guide=data.guidance[key];el('templateGuidance').hidden=!guide;el('templateGuidance').open=false;el('templateGuidanceText').textContent=guide?.note||'';el('templateSources').replaceChildren();
      for(const [label,url] of guide?.links||[]){const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',action(()=>openSource(url)));el('templateSources').append(button);}
      el('templateReviewDate').textContent='Hinweise geprüft am '+data.reviewDate+'. Sie werden nicht in den Brief übernommen.';
    }else if(tab==='snippets'){
      snippet=item?{id:item.suggested?'':item.id,name:item.name,text:item.text,suggested:Boolean(item.suggested)}:{id:'',name:'',text:'',suggested:false};
      el('snippetName').value=snippet.name;el('snippetText').value=snippet.text;el('snippetOrigin').textContent=snippet.suggested?'Textvorschlag – du kannst daraus einen eigenen Textbaustein speichern.':snippet.id?'Dein gespeicherter Textbaustein.':'Neuer Textbaustein. Gib einen Namen und den wiederkehrenden Text ein.';el('deleteSnippet').hidden=!snippet.id;
    }else{
      head=item?structuredClone(item):{id:'',name:'',letterhead:normalizeLetterhead()};fillHead();
    }
    renderList();updateContext();clean();
  }
  function readHead(){return {id:head.id,name:el('managedHeadName').value,letterhead:{enabled:true,title:el('managedHeadTitle').value,subtitle:el('managedHeadSubtitle').value,contact:el('managedHeadContact').value,footer:el('managedHeadFooter').value,logo:head.letterhead.logo}};}
  function fillHead(){
    for(const [id,value] of [['managedHeadName',head.name],['managedHeadTitle',head.letterhead.title],['managedHeadSubtitle',head.letterhead.subtitle],['managedHeadContact',head.letterhead.contact],['managedHeadFooter',head.letterhead.footer]])el(id).value=value;
    el('deleteLetterhead').hidden=!head.id;paintHead();
  }
  async function paintHead(){
    const draft=readHead();for(const field of ['Title','Subtitle','Contact','Footer'])el('managedPreview'+field).textContent=draft.letterhead[field.toLocaleLowerCase('en')];
    const ref=draft.letterhead.logo,image=el('managedPreviewLogo'),ticket=epoch;
    image.hidden=!ref;el('managedRemoveLogo').hidden=!ref;el('managedLogoName').textContent=ref?.name||'PNG oder JPG, höchstens 20 MB.';
    if(!ref){image.removeAttribute('src');return;}
    try{const url=await store.objectUrl(ref);if(epoch===ticket&&head.letterhead.logo?.id===ref.id)image.src=url;}catch(error){report(error.message,true);}
  }
  function validateHead(){
    const item=readHead(),letterhead=normalizeLetterhead(item.letterhead);letterheadLayout(letterhead,'formB');
    if(![letterhead.title,letterhead.subtitle,letterhead.contact,letterhead.footer,letterhead.logo].some(Boolean))throw new Error('Bitte einen Briefkopf ausfüllen oder ein Logo auswählen.');
    return {...item,name:item.name.trim(),letterhead};
  }
  function updateContext(){
    const target=getTarget();el('templatesContext').hidden=!target;el('templatesContext').textContent=target?'Geöffneter Brief: '+target.title:'';el('templatesBack').textContent=target?'Zurück zum Brief':'Zurück zu Meine Briefe';
    el('replaceFromTemplate').hidden=!target;el('insertSnippet').textContent=target?'Text an den geöffneten Brief anhängen':'Neuen Brief mit diesem Text beginnen';el('useManagedLetterhead').textContent=target?'Diesen Briefkopf im geöffneten Brief verwenden':'Neuen Brief mit diesem Briefkopf beginnen';
  }
  async function chooseTab(next,focus=false){
    if(next!==tab&&!await mayLeave())return false;tab=next;
    for(const button of document.querySelectorAll('[data-template-tab]')){const active=button.dataset.templateTab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;if(active){el('templatesWorkspace').setAttribute('aria-labelledby',button.id);if(focus)button.focus();}}
    el('letterTemplateDetail').hidden=tab!=='letters';el('snippetDetail').hidden=tab!=='snippets';el('letterheadDetail').hidden=tab!=='letterheads';el('newSnippet').hidden=tab!=='snippets';el('newLetterhead').hidden=tab!=='letterheads';el('templateCategoryField').hidden=tab!=='letters';
    el('templateSearch').value='';el('templateSearch').placeholder=tab==='letters'?'Briefvorlagen durchsuchen …':tab==='snippets'?'Texte durchsuchen …':'Briefköpfe durchsuchen …';
    select(entries()[0]?.id||'');report('');return true;
  }
  const tabs=[...document.querySelectorAll('[data-template-tab]')];
  for(const button of tabs){button.addEventListener('click',action(()=>chooseTab(button.dataset.templateTab)));button.addEventListener('keydown',action(async event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const index=tabs.indexOf(button),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;await chooseTab(tabs[next].dataset.templateTab,true);}));}
  el('templateSearch').addEventListener('input',renderList);el('templateCategory').addEventListener('change',renderList);
  el('templatesBack').addEventListener('click',action(async()=>{if(await mayLeave())onBack();}));
  el('newSnippet').addEventListener('click',action(async()=>{if(await mayLeave()){select('');el('snippetName').focus();}}));
  el('newLetterhead').addEventListener('click',action(async()=>{if(await mayLeave()){select('');el('managedHeadName').focus();}}));
  for(const id of ['snippetName','snippetText','managedHeadName','managedHeadTitle','managedHeadSubtitle','managedHeadContact','managedHeadFooter'])el(id).addEventListener('input',()=>{updateDirty();if(tab==='letterheads')void paintHead();});
  const templateValues=()=>el('useTemplateFields').checked&&!el('templateFieldChoice').hidden?getTarget()?.letter||{}:{};
  el('useTemplateFields').addEventListener('change',()=>select(selection));
  el('newFromTemplate').addEventListener('click',action(()=>onUse('letter',selection,true,templateValues())));
  el('replaceFromTemplate').addEventListener('click',action(()=>onUse('letter',selection,false,templateValues())));
  el('insertSnippet').addEventListener('click',action(async()=>{const text=el('snippetText').value.trim();if(!text){report('Bitte zuerst einen Text eingeben.',true);el('snippetText').focus();return;}await onUse('snippet',{name:el('snippetName').value.trim(),text},!getTarget());clean();}));
  el('saveSnippet').addEventListener('click',action(async()=>{
    const name=el('snippetName').value.trim(),text=el('snippetText').value.trim();if(!name||!text){report('Bitte einen Namen und den Text eingeben.',true);el(!name?'snippetName':'snippetText').focus();return;}
    const item={id:snippet.id||crypto.randomUUID(),name,text};await saveSnippets([...getData().snippets.filter(entry=>entry.id!==item.id),item]);select(item.id);report('Textbaustein gespeichert. Bereits geschriebene Briefe bleiben unverändert.');
  }));
  el('deleteSnippet').addEventListener('click',action(async()=>{if(!snippet.id)return;if(!await confirm({title:'Textbaustein löschen?',message:'„'+snippet.name+'“ wird aus deinen Vorlagen entfernt. Bereits eingefügte Texte bleiben in den Briefen erhalten.',acceptLabel:'Textbaustein löschen'}))return;await saveSnippets(getData().snippets.filter(item=>item.id!==snippet.id));select(entries()[0]?.id||'');report('Textbaustein gelöscht.');}));
  el('saveLetterhead').addEventListener('click',action(async()=>{
    const item=validateHead();if(!item.name){report('Bitte einen Namen für deine Briefkopf-Vorlage eingeben.',true);el('managedHeadName').focus();return;}item.id ||=crypto.randomUUID();await saveHeads([...getData().heads.filter(entry=>entry.id!==item.id),item]);select(item.id);report('Briefkopf gespeichert. Bereits geschriebene Briefe bleiben unverändert.');
  }));
  el('deleteLetterhead').addEventListener('click',action(async()=>{if(!head.id)return;if(!await confirm({title:'Briefkopf löschen?',message:'„'+head.name+'“ wird aus deinen Vorlagen entfernt. Die Briefköpfe in vorhandenen Briefen bleiben erhalten.',acceptLabel:'Briefkopf löschen'}))return;await saveHeads(getData().heads.filter(item=>item.id!==head.id));select(entries()[0]?.id||'');report('Briefkopf gelöscht.');}));
  el('useManagedLetterhead').addEventListener('click',action(async()=>{const item=validateHead();await onUse('letterhead',item,!getTarget());clean();}));
  el('managedAddLogo').addEventListener('click',()=>el('managedLogoFile').click());
  el('managedRemoveLogo').addEventListener('click',()=>{head.letterhead.logo=null;void paintHead();updateDirty();});
  el('managedLogoFile').addEventListener('change',action(async()=>{
    const file=el('managedLogoFile').files[0];el('managedLogoFile').value='';if(!file||busy)return;
    const owner=getScope(),ticket=epoch;busy=true;el('managedAddLogo').disabled=true;report('Logo wird vorbereitet …');
    try{const bytes=new Uint8Array(await file.arrayBuffer()),ref=await inspectImage(bytes,file.name);if(ref.type==='application/pdf')throw new Error('Für ein Logo bitte ein PNG- oder JPG-Bild wählen.');if(owner!==getScope()||ticket!==epoch){report('');return;}await store.put(bytes,owner);if(owner!==getScope()||ticket!==epoch){report('');return;}head.letterhead.logo=ref;await paintHead();updateDirty();report('Logo vorbereitet. Mit „Briefkopf speichern“ bleibt es in der Vorlage.');}
    finally{busy=false;el('managedAddLogo').disabled=false;}
  }));
  const category=el('templateCategory');for(const label of [...new Set(Object.values(getData().categories))].sort((a,b)=>a.localeCompare(b,'de')))category.add(new Option(label,label));
  return {
    async open(next='letters',draft=null){if(!await mayLeave())return false;await chooseTab(next);if(draft){head={id:'',name:'',letterhead:structuredClone(draft)};selection='';fillHead();clean();baseline='';updateDirty();}updateContext();return true;},
    mayLeave,dirty,isBusy:()=>busy,
    reset(){scope=getScope();epoch++;selection='';baseline='';snippet={id:'',name:'',text:'',suggested:false};head={id:'',name:'',letterhead:normalizeLetterhead()};tab='letters';el('snippetName').value='';el('snippetText').value='';fillHead();clean();report('');},
    refresh(){if(scope!==getScope()){this.reset();return;}renderList();updateContext();},
    draftAssetRefs(){return head.letterhead.logo?[head.letterhead.logo]:[];},
  };
}
