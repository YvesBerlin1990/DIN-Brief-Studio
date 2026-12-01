import { PREVIEW_PAGE_GAP_MM, previewTop, paginateLetter } from '../letter/letter-pagination.js';
import { signatureLayout } from '../library/document-assets.js';

export function beginInlineEditing(element){
  if(!element.classList.contains('paginated-inline'))return;
  for(const spacer of element.querySelectorAll('.pagination-line-break'))spacer.remove();
  for(const hidden of element.querySelectorAll('.pagination-omitted,.pagination-tab'))hidden.replaceWith(...hidden.childNodes);
  element.classList.remove('paginated-inline');delete element.dataset.lineLayout;
}

// Ein Tabulator wird wie im PDF als ein Leerzeichen gezeigt (.pagination-tab).
// Der Text selbst bleibt unverändert, damit das Feld beim Bearbeiten stimmt.
function appendPrintedText(fragment,text){
  text.split(/(\t)/).forEach(part=>{
    if(part==='\t'){const tab=document.createElement('span');tab.className='pagination-tab';tab.textContent=part;fragment.append(tab);}
    else if(part)fragment.append(document.createTextNode(part));
  });
}

function showInlineLines(element,block,text,lineHeight){
  if(element===document.activeElement||!block)return;
  const key=JSON.stringify([text,block.lines.map(line=>[line.pageIndex,line.topMm,line.sourceFrom,line.sourceTo])]);
  if(element.dataset.lineLayout===key)return;
  const fragment=document.createDocumentFragment();let offset=0,previous=null;
  const addHidden=end=>{if(end>offset){const span=document.createElement('span');span.className='pagination-omitted';span.textContent=text.slice(offset,end);fragment.append(span);offset=end;}};
  // Eine leere letzte Zeile nach einem Umbruch bekommt wie im PDF ihren Platz.
  for(const line of block.lines.filter((line,index,all)=>line.runs.length||(index>0&&index===all.length-1))){
    addHidden(line.sourceFrom);
    const gap=previous?previewTop(line.pageIndex,line.topMm)-previewTop(previous.pageIndex,previous.topMm)-lineHeight:previewTop(line.pageIndex,line.topMm)-previewTop(block.lines[0].pageIndex,block.lines[0].topMm);
    if(previous||gap>0){const spacer=document.createElement('span');spacer.className='pagination-line-break';spacer.style.height=`${Math.max(0,gap)}mm`;spacer.contentEditable='false';spacer.setAttribute('aria-hidden','true');fragment.append(spacer);}
    appendPrintedText(fragment,text.slice(line.sourceFrom,line.sourceTo));offset=line.sourceTo;previous=line;
  }
  addHidden(text.length);element.replaceChildren(fragment);element.classList.add('paginated-inline');element.dataset.lineLayout=key;
}

export function createPaginatedPreview({page,content,body,guides,textEditors,getState,loadExporter,onReady,onError}) {
  let timer,latestKey='',cachedKey='',cachedPlan,running=false;
  const measurers=new Map();
  const position=(element,lines)=>{
    if(!element)return;
    if(!lines.length){element.style.display='none';return;}
    element.style.display='';
    const first=lines[0],last=lines.at(-1);
    element.style.top=`${previewTop(first.pageIndex,first.topMm)}mm`;
    element.style.height=`${previewTop(last.pageIndex,last.bottomMm)-previewTop(first.pageIndex,first.topMm)}mm`;
  };
  function apply(plan){
    const state=getState();
    if(!textEditors.setPagination(plan,state.bodyDocument))return;
    page.classList.add('paginated-letter');content.style.top='0mm';
    page.style.setProperty('--pagination-line-height',`${plan.lineHeightMm}mm`);    const fields={subject:'previewSubject',salutation:'previewSalutation',closing:'previewClosing',signature:'previewSignature'};
    for(const [kind,id] of Object.entries(fields)){
      const element=document.getElementById(id),block=plan.blocks.find(block=>block.kind===kind);
      position(element,block?.lines||[]);showInlineLines(element,block,String(state[kind==='signature'?'senderName':kind]||''),plan.lineHeightMm);
    }
    const bodyLines=plan.commands.filter(line=>line.kind==='body');position(body,bodyLines);
    const attachments=document.getElementById('previewAttachments');
    attachments.replaceChildren();
    const attachmentLines=plan.commands.filter(line=>line.kind==='attachment'||line.kind==='attachments-title');
    attachments.hidden=!attachmentLines.length;
    for(const line of attachmentLines){const row=document.createElement('div');row.textContent=line.text.replaceAll('\t',' ');row.className='paginated-attachment';row.style.top=`${previewTop(line.pageIndex,line.topMm)}mm`;if(line.kind==='attachments-title')row.style.fontWeight='600';attachments.append(row);}
    const image=document.getElementById('previewSignatureImage');
    if(plan.signature){image.style.top=`${previewTop(plan.signature.pageIndex,plan.signature.topMm)}mm`;image.style.height='0';const img=image.querySelector('img');if(img){img.style.top='0';img.style.width=`${plan.signature.widthMm}mm`;img.style.height=`${plan.signature.heightMm}mm`;}}
    const height=297*plan.pageCount+PREVIEW_PAGE_GAP_MM*(plan.pageCount-1);
    page.style.minHeight=`${height}mm`;
    guides.replaceChildren();
    const footer=document.getElementById('previewFooter');
    for(let index=0;index<plan.pageCount;index++){
      const frame=document.createElement('div');frame.className='page-frame';frame.style.top=`${previewTop(index,0)}mm`;guides.append(frame);
      if(index&&footer&&!footer.hidden){const copy=footer.cloneNode(true);copy.removeAttribute('id');copy.style.top=`${previewTop(index,282)}mm`;guides.append(copy);}
      if(plan.pageCount>1){const number=document.createElement('span');number.className='preview-page-number';number.textContent=`Seite ${index+1} von ${plan.pageCount}`;number.style.top=`${previewTop(index,footer&&!footer.hidden?290.18:284.18)}mm`;guides.append(number);}
    }
    page.dataset.letterPages=String(plan.pageCount);
    page.dataset.pagination='ready';
    const attachmentCount=state.includeAttachmentFiles?(state.attachmentFiles||[]).reduce((sum,file)=>sum+(file.type==='application/pdf'?file.pages:1),0):0;
    onReady(plan.pageCount,attachmentCount);
  }
  async function calculate(){
    if(running)return;
    running=true;
    try{
      while(latestKey!==cachedKey){
        const key=latestKey,state=structuredClone(getState());
        try{
          const {createPdfArtifact}=await loadExporter();
          const {pagination,measure}=await createPdfArtifact(state,{layoutOnly:true});
          measurers.set(state.bodyFont,measure);
          if(key!==latestKey)continue;
          cachedKey=key;cachedPlan=pagination;apply(pagination);
        }catch(error){if(key===latestKey){page.dataset.pagination='error';onError(error);break;}}
      }
    }finally{running=false;}
  }
  // Unterkante des Briefinhalts auf Seite 1 aus derselben Seitenberechnung wie die PDF (null, solange keine Messung geladen ist).
  function contentBottomMm(state){
    const measure=measurers.get(state.bodyFont);
    if(!measure)return null;
    const plan=paginateLetter(state,measure,state.signatureImage?signatureLayout(state):null);
    if(plan.pageCount>1)return Infinity;
    const bottoms=plan.commands.map(line=>line.bottomMm);
    if(plan.signature)bottoms.push(plan.signature.topMm+plan.signature.heightMm);
    return bottoms.length?Math.max(...bottoms):0;
  }
  return {contentBottomMm,schedule(){
    latestKey=JSON.stringify(getState());
    clearTimeout(timer);
    if(latestKey===cachedKey&&cachedPlan){apply(cachedPlan);return;}
    const state=getState(),measure=measurers.get(state.bodyFont);
    if(measure){
      cachedPlan=paginateLetter(state,measure,state.signatureImage?signatureLayout(state):null);cachedKey=latestKey;apply(cachedPlan);return;
    }
    textEditors.clearPagination();page.dataset.pagination='pending';timer=setTimeout(calculate,80);
  }};
}
