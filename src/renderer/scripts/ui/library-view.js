import {hasMeaningfulDraft} from '../letter/letter-layout.js';
import {bodyDocumentText} from '../letter/letter-text.js';
import {hasMeaningfulFiling,normalizeFiling,FILING_STATUSES,reminderLabel,reminderState,activityDate} from '../library/document-filing.js';

const defaultName=title=>!title||['Neuer Brief','Unbenannter Brief'].includes(title);
function hasAdditionalContent(letter={}) {
  try{if(bodyDocumentText(letter.bodyDocument).trim())return true;}catch{return true;}
  return ['senderStreet','senderCity','senderCountry','senderContact','place','salutation','closing','customerId','contractId','theirReference','ourReference'].some(key=>String(letter[key]||'').trim())
    ||Boolean(letter.attachmentFiles?.length||letter.signatureImage||letter.letterhead?.enabled||letter.letterhead?.title||letter.letterhead?.logo);
}
// The internal empty working draft is kept in storage, but is not a saved letter.
export function isLibraryPlaceholder(item) {
  return !item.deletedAt&&defaultName(item.title)&&!hasMeaningfulDraft(item.letter)&&!hasAdditionalContent(item.letter)&&!hasMeaningfulFiling(item.filing)
    &&!(item.revisions||[]).some(version=>!defaultName(version.title)||hasMeaningfulDraft(version.letter)||hasAdditionalContent(version.letter));
}

// After a row action re-renders the list, keep keyboard focus at the same or the next row.
const pendingFocus=new WeakMap();
function restoreRowFocus(list) {
  const target=pendingFocus.get(list);if(!target)return;
  const active=document.activeElement;
  if(active?.closest?.('dialog[open]'))return;
  if(active&&active!==document.body&&active.isConnected&&!list.contains(active)){pendingFocus.delete(list);return;}
  if(active&&list.contains(active)&&active.isConnected&&active.closest('.document-row')){pendingFocus.delete(list);return;}
  pendingFocus.delete(list);
  const rows=[...list.querySelectorAll('.document-row')];
  const row=rows.find(node=>node.dataset.documentId===target.id)||rows[Math.min(target.index,rows.length-1)];
  if(row)row.querySelector('.document-row-actions summary')?.focus();
  else document.getElementById('libraryTitle')?.focus();
}

export function renderLibraryRows({list,documents,activeId,onOpen,onHistory,onFiling,onCopy,onTrash,onRestore,onPurge}) {
  const openMenus=new Set([...list.querySelectorAll('details[open]')].map(node=>node.dataset.documentMenu));
  list.replaceChildren();
  let rowIndex=0;
  for(const item of documents) {
    const trash=Boolean(item.deletedAt),filing=normalizeFiling(item.filing);
    const index=rowIndex++;
    const row=document.createElement('div');row.className='document-row'+(item.id===activeId&&!trash?' is-current':'');row.dataset.documentId=item.id;
    const open=document.createElement(trash?'div':'button');open.className='document-open'+(trash?' document-summary':'');
    if(!trash){open.type='button';open.addEventListener('click',()=>onOpen(item));}
    const title=document.createElement('strong');title.textContent=item.title;
    const recipient=document.createElement('span');recipient.textContent=item.letter.recipient?.split('\n')[0]||'Empfänger noch offen';
    recipient.className='document-recipient';
    open.append(title,recipient);
    const subjectText=String(item.letter.subject||'').trim();
    if(subjectText&&subjectText!==item.title){const subject=document.createElement('span');subject.className='document-subject';subject.textContent=subjectText;open.append(subject);}
    if(item.id===activeId&&!trash){const current=document.createElement('span');current.className='document-current';current.textContent='Zuletzt geöffnet';open.append(current);}
    const metadata=document.createElement('div');metadata.className='document-state';
    const state=document.createElement('span');state.className='document-filing-label';state.textContent=[filing.group,FILING_STATUSES[filing.status]].filter(Boolean).join(' · ');
    metadata.append(state);
    const reminder=reminderLabel(filing);
    if(reminder||filing.awaitingReply){const note=document.createElement('span');note.className='document-reminder';note.textContent=[reminder,filing.awaitingReply?'Antwort offen':''].filter(Boolean).join(' · ');if(['today','overdue'].includes(reminderState(filing)))note.classList.add('document-reminder-due');metadata.append(note);}
    const activity=document.createElement('time');activity.className='document-activity';activity.dateTime=trash?item.deletedAt:activityDate(item);activity.textContent=new Date(activity.dateTime).toLocaleDateString('de-DE');
    const actions=document.createElement('details');actions.className='document-row-actions';actions.dataset.documentMenu=item.id;actions.open=openMenus.has(item.id);
    const summary=document.createElement('summary');summary.textContent='…';summary.setAttribute('aria-label','Weitere Möglichkeiten für '+item.title);summary.title='Weitere Möglichkeiten';
    actions.addEventListener('toggle',()=>{if(actions.open)for(const other of list.querySelectorAll('details[open]'))if(other!==actions)other.open=false;});
    actions.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();actions.open=false;summary.focus();}});
    const menu=document.createElement('div');menu.className='document-action-menu';menu.setAttribute('aria-label','Möglichkeiten für '+item.title);
    const action=(label,name,callback)=>{const button=document.createElement('button');button.type='button';button.className='ghost-btn';button.textContent=label;button.dataset.documentAction=name;button.setAttribute('aria-label',label+': '+item.title);button.addEventListener('click',()=>{actions.open=false;pendingFocus.set(list,{id:name==='copy'||name==='filing'||name==='history'?item.id:'',index});summary.focus();callback(item);});menu.append(button);};
    if(trash){action('Wiederherstellen','restore',onRestore);action('Endgültig löschen','purge',onPurge);}
    else{action('Ablage bearbeiten','filing',onFiling);action('Frühere Fassungen','history',onHistory);action('Kopie erstellen','copy',onCopy);action('In den Papierkorb','trash',onTrash);}
    actions.append(summary,menu);row.append(open,metadata,activity,actions);list.append(row);
  }
  restoreRowFocus(list);
}

// This is a readable excerpt, not a scaled print preview. All user text stays text.
export function renderLibraryPreview({root,item,activeId}) {
  root.hidden=!item;
  const button=root.querySelector('#resumeActiveDocument');button.hidden=!item;
  if(!item){delete button.dataset.documentId;return;}
  const letter=item.letter||{};
  root.querySelector('#libraryPreviewLabel').textContent=item.id===activeId?'Zuletzt geöffnet':'Aus deiner Auswahl';
  root.querySelector('#libraryPreviewTitle').textContent=item.title||'Neuer Brief';
  const date=new Date(activityDate(item));
  root.querySelector('#libraryPreviewDate').textContent=Number.isFinite(date.getTime())?'Bearbeitet am '+date.toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'}):'';
  root.querySelector('#libraryPreviewRecipient').textContent=String(letter.recipient||'').trim()||'Empfänger noch offen';
  const subject=root.querySelector('#libraryPreviewSubject');subject.textContent=String(letter.subject||'').trim();subject.hidden=!subject.textContent;
  let body=String(letter.bodyText||'');
  if(letter.bodyDocument)try{body=bodyDocumentText(letter.bodyDocument);}catch{/* The plain text remains readable for an older draft. */}
  const text=body.trim();
  let excerpt=text;
  if(text.length>320){const short=text.slice(0,320),space=short.lastIndexOf(' ');excerpt=short.slice(0,space>250?space:320).trimEnd()+' …';}
  root.querySelector('#libraryPreviewBody').textContent=excerpt||'Der Brief enthält noch keinen Text. Öffne ihn, um weiterzuschreiben.';
  button.dataset.documentId=item.id;button.title=item.title||'';
  button.textContent=item.id===activeId?'Brief fortsetzen':'Brief öffnen';
}
