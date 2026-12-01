import {normalizeDocumentExtras,normalizeLetterhead,normalizeLetterheads,letterheadLayout,signatureLayout} from '../library/document-assets.js';
import {inspectAsset} from '../library/asset-storage.js';

export function createDocumentExtras({getState,getDocumentId,store,commit,loadPdfLibraries,getTemplates,confirm,saveBlob,setStatus}) {
  const element=id=>document.getElementById(id);
  const inputs={title:'letterheadTitle',subtitle:'letterheadSubtitle',contact:'letterheadContact',footer:'letterheadFooter'};
  let currentKey='',filesKey='',decorationKey='',templateKey='',issue='',busy=false,viewedAsset=null,epoch=0,pendingUpload=Promise.resolve();
  const drafts=new Map();
  const token=()=>`${store.scope()}:${getDocumentId()}:${epoch}`;
  const report=message=>{element('documentExtrasStatus').textContent=message;element('documentExtrasStatus').hidden=!message;if(message)setStatus(message);};
  const failure=error=>{let message=error?.message||'Die Datei konnte nicht verarbeitet werden.';message=message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');if(/ENOSPC|SQLITE_FULL|disk is full/i.test(message))message='Der Speicherplatz ist voll. Die Datei konnte nicht hinzugefügt werden.';else if(/EPERM|EACCES|readonly database/i.test(message))message='Die Dateiablage ist nicht beschreibbar. Bitte die Zugriffsrechte prüfen.';report(message);};
  const action=handler=>async event=>{try{await handler(event);}catch(error){failure(error);}};
  const inspect=(bytes,name)=>inspectAsset(bytes,name,loadPdfLibraries);
  const stillCurrent=key=>{if(token()!==key)throw new Error('Der Brief wurde inzwischen gewechselt. Bitte die Datei beim gewünschten Brief erneut auswählen.');};
  function setBusy(value){busy=value;for(const id of ['addAttachmentFiles','addLogo','addSignatureImage'])element(id).disabled=value;}
  async function importFiles(input,kind) {
    const files=[...input.files||[]];input.value='';if(!files.length)return;
    if(busy)throw new Error('Bitte kurz warten, bis die Dateien verarbeitet sind.');
    const key=token(),owner=store.scope();setBusy(true);report('Dateien werden vorbereitet …');
    try {
      const prepared=[];
      for(const file of files){const bytes=new Uint8Array(await file.arrayBuffer()),ref=await inspect(bytes,file.name);if(kind!=='attachment'&&ref.type==='application/pdf')throw new Error('Für Logo und Unterschrift als Bild bitte ein PNG- oder JPG-Bild wählen.');prepared.push({bytes,ref});}
      stillCurrent(key);
      const buildPatch=state=>kind==='attachment'?{attachmentFiles:[...state.attachmentFiles,...prepared.map(item=>item.ref)]}:kind==='logo'?{letterhead:{...state.letterhead,enabled:true,logo:prepared[0].ref}}:{signatureImage:prepared[0].ref};
      normalizeDocumentExtras({...getState(),...buildPatch(getState())});
      for(const item of prepared)await store.put(item.bytes,owner);
      stillCurrent(key);const current=getState(),patch=buildPatch(current);normalizeDocumentExtras({...current,...patch});commit(patch,kind==='attachment'?'Vor dem Hinzufügen von Anlagendateien':'Vor dem Einfügen eines Bildes');report('');setStatus(kind==='attachment'?'Anlagendateien zum Brief hinzugefügt':'Bild zum Brief hinzugefügt');
    } finally {setBusy(false);}
  }
  for(const [button,input,kind] of [['addAttachmentFiles','attachmentFileInput','attachment'],['addLogo','logoFileInput','logo'],['addSignatureImage','signatureFileInput','signature']]){
    element(button).addEventListener('click',()=>element(input).click());element(input).addEventListener('change',action(()=>{pendingUpload=importFiles(element(input),kind);return pendingUpload;}));
  }
  for(const [key,id] of Object.entries(inputs))element(id).addEventListener('input',()=>{
    drafts.set(key,element(id).value);
    const head={...getState().letterhead,...Object.fromEntries(drafts)};
    try{normalizeLetterhead(head);letterheadLayout(head,getState().layoutMode);issue='';drafts.clear();for(const field of Object.values(inputs))element(field).setCustomValidity('');commit({letterhead:head});report('');}
    catch(error){issue=error.message;element(id).setCustomValidity(issue);report(issue);}
  });
  element('letterheadEnabled').addEventListener('change',()=>{commit({letterhead:{...getState().letterhead,enabled:element('letterheadEnabled').checked}});});
  element('includeAttachmentFiles').addEventListener('change',()=>commit({includeAttachmentFiles:element('includeAttachmentFiles').checked}));
  element('signatureWidthMm').addEventListener('change',()=>commit({signatureWidthMm:Number(element('signatureWidthMm').value)}));
  element('removeLogo').addEventListener('click',()=>commit({letterhead:{...getState().letterhead,logo:null}},'Vor dem Entfernen des Logos'));
  element('removeSignatureImage').addEventListener('click',()=>commit({signatureImage:null},'Vor dem Entfernen der Unterschrift als Bild'));
  element('useAttachmentNames').addEventListener('click',action(async()=>{
    const names=getState().attachmentFiles.map(ref=>ref.name).join('\n');
    if(getState().attachments.trim() && !await confirm({title:'Anlagenliste ersetzen?',message:'Die gedruckte Anlagenliste wird durch die Dateinamen ersetzt. Du kannst die Liste anschließend weiter bearbeiten. Die Dateien bleiben erhalten.',acceptLabel:'Dateinamen übernehmen'}))return;
    commit({attachments:names},'Vor dem Ändern der Anlagenliste');setStatus('Dateinamen in die gedruckte Anlagenliste übernommen');
  }));
  element('letterheadTemplate').addEventListener('change',()=>{element('applyLetterhead').disabled=!element('letterheadTemplate').value;});
  element('applyLetterhead').addEventListener('click',action(()=>{
    const selected=getTemplates().find(item=>item.id===element('letterheadTemplate').value);if(!selected)return;
    issue='';drafts.clear();for(const id of Object.values(inputs))element(id).setCustomValidity('');
    const head={...structuredClone(selected.letterhead),enabled:true};letterheadLayout(head,getState().layoutMode);
    commit({letterhead:head},'Vor dem Übernehmen eines Briefkopfs');
  }));
  async function saveFile(ref){const bytes=await store.get(ref.id);const saved=await saveBlob(new Blob([bytes],{type:ref.type}),ref.name);setStatus(saved?'Anlagendatei gespeichert':'Speichern abgebrochen');}
  async function openFile(ref){
    if(ref.type==='application/pdf'){
      const popup=globalThis.desktopBridge?null:window.open('','_blank');
      try{if(globalThis.desktopBridge)await desktopBridge.previewPdf(await store.get(ref.id));else if(popup)popup.location.href=await store.objectUrl(ref);else throw new Error('Der Browser hat das Öffnen blockiert. Bitte die Datei speichern.');}catch(error){popup?.close();throw error;}
    }else{
      viewedAsset=ref;element('assetPreviewTitle').textContent=ref.name;element('assetPreviewImage').src=await store.objectUrl(ref);element('assetPreviewDialog').showModal();
    }
  }
  element('savePreviewAsset').addEventListener('click',action(()=>viewedAsset&&saveFile(viewedAsset)));
  function renderFiles(state){
    const key=JSON.stringify([token(),state.attachmentFiles]);if(key===filesKey)return;filesKey=key;
    const list=element('attachmentFileList');list.replaceChildren();element('attachmentFileCount').textContent=state.attachmentFiles.length?`(${state.attachmentFiles.length})`:'';
    element('useAttachmentNames').hidden=!state.attachmentFiles.length;
    state.attachmentFiles.forEach((ref,index)=>{
      const row=document.createElement('div');row.className='attachment-file-row';
      const name=document.createElement('strong');name.textContent=ref.name;const details=document.createElement('small');details.textContent=`${ref.type==='application/pdf'?`${ref.pages} ${ref.pages===1?'Seite':'Seiten'}`:'Bild'} · ${new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(ref.size/1024)} KB`;
      const actions=document.createElement('div');actions.className='attachment-file-actions';
      const button=(text,command,handler,disabled=false)=>{const control=document.createElement('button');control.type='button';control.className='ghost-btn';control.textContent=text;control.dataset.fileAction=command;control.disabled=disabled;control.setAttribute('aria-label',`${text}: ${ref.name}`);control.addEventListener('click',action(handler));actions.append(control);};
      button('Öffnen','open',()=>openFile(ref));button('Datei speichern','save',()=>saveFile(ref));
      const move=delta=>{const files=[...getState().attachmentFiles];[files[index],files[index+delta]]=[files[index+delta],files[index]];commit({attachmentFiles:files},'Vor dem Sortieren der Anlagen');};
      button('Nach oben','up',()=>move(-1),index===0);button('Nach unten','down',()=>move(1),index===state.attachmentFiles.length-1);
      button('Entfernen','remove',()=>{commit({attachmentFiles:getState().attachmentFiles.filter((_,position)=>position!==index)},'Vor dem Entfernen einer Anlagendatei');setStatus('Datei aus diesem Brief entfernt. Die Originaldatei bleibt erhalten.');});
      row.append(name,details,actions);list.append(row);
    });
  }
  async function setImage(image,ref,key){
    image.hidden=!ref;if(!ref){image.removeAttribute('src');return;}
    const url=await store.objectUrl(ref);if(token()===key)image.src=url;
  }
  function sync(){
    const state=getState(),key=token();
    if(currentKey!==key){currentKey=key;issue='';drafts.clear();report('');element('letterheadTemplate').value='';element('applyLetterhead').disabled=true;for(const id of Object.values(inputs))element(id).setCustomValidity('');}
    for(const [field,id] of Object.entries(inputs))if(!drafts.has(field)&&element(id).value!==state.letterhead[field])element(id).value=state.letterhead[field];
    element('letterheadEnabled').checked=state.letterhead.enabled;element('signatureWidthMm').value=String(state.signatureWidthMm);
    const templates=getTemplates(),savedKey=JSON.stringify([store.scope(),templates]);
    if(savedKey!==templateKey){templateKey=savedKey;const select=element('letterheadTemplate'),selected=select.value;select.replaceChildren(new Option('Vorlage auswählen …',''));for(const template of templates)select.add(new Option(template.name,template.id));select.value=templates.some(item=>item.id===selected)?selected:'';element('applyLetterhead').disabled=!select.value;}
    renderFiles(state);
    element('includeAttachmentFilesField').hidden=!state.attachmentFiles.length;element('includeAttachmentFiles').checked=state.includeAttachmentFiles;
    const hint=element('documentFilesExportHint');
    hint.hidden=!state.attachmentFiles.length&&!state.letterhead.enabled&&!state.signatureImage;
    hint.textContent=[state.attachmentFiles.length?(state.includeAttachmentFiles?'PDF und Druck enthalten die Anlagendateien in der angezeigten Reihenfolge.':'PDF und Druck enthalten nur den Brief.')+' Die Word-Datei enthält den Brief ohne angefügte Dateien.':'', 'Drucken öffnet die fertige PDF. Dort kannst du Drucker und Seiten wählen.'].filter(Boolean).join(' ');
    const next=JSON.stringify([key,state.letterhead,state.signatureImage,state.signatureWidthMm,state.layoutMode,state.verticalSpacing?.closingSignature]);
    if(decorationKey===next)return;decorationKey=next;
    element('removeLogo').hidden=!state.letterhead.logo;element('removeSignatureImage').hidden=!state.signatureImage;
    setImage(element('logoImagePreview'),state.letterhead.logo,key).catch(failure);setImage(element('signatureImagePreview'),state.signatureImage,key).catch(failure);
    const head=element('previewLetterhead'),footer=element('previewFooter'),signature=element('previewSignatureImage');
    head.hidden=!state.letterhead.enabled;footer.hidden=!state.letterhead.enabled||!state.letterhead.footer;footer.textContent=state.letterhead.footer;
    const headText=element('previewLetterheadText');headText.replaceChildren();element('previewLogo').hidden=true;
    if(state.letterhead.enabled){
      try{const layout=letterheadLayout(state.letterhead,state.layoutMode);for(const row of layout.rows){const line=document.createElement('p');line.dataset.headRow='';line.dataset.bold=String(row.bold);line.textContent=row.text;line.style.top=row.topMm+'mm';line.style.fontSize=row.fontSizePt+'pt';headText.append(line);}if(layout.logo){const image=element('previewLogo');image.style.left=(layout.logo.xMm-25)+'mm';image.style.top=layout.logo.topMm+'mm';image.style.width=layout.logo.widthMm+'mm';image.style.height=layout.logo.heightMm+'mm';setImage(image,state.letterhead.logo,key).catch(failure);}}
      catch(error){report(error.message);}
    }
    signature.hidden=!state.signatureImage;
    if(state.signatureImage){const rect=signatureLayout(state),image=signature.querySelector('img');image.style.top=rect.offsetTopMm+'mm';image.style.width=rect.widthMm+'mm';image.style.height=rect.heightMm+'mm';setImage(image,state.signatureImage,key).catch(failure);}
  }
  return {sync,inspect,validationIssue:()=>getState().letterhead.enabled?issue:'',isBusy:()=>busy,whenIdle:()=>pendingUpload.catch(()=>{}),reset(){epoch++;currentKey='';}};
}
