import {isValidIsoDate} from '../letter/letter-layout.js';
export const FILING_STATUSES = Object.freeze({draft:'Entwurf',ready:'Fertig',sent:'Versendet'});
const record=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
export function normalizeFiling(value = {}) {
  if(!record(value))throw new Error('Die Ablageangaben sind ungültig.');
  const string=(key,max)=>{if(value[key]!=null&&typeof value[key]!=='string')throw new Error('Die Ablageangaben sind ungültig.');const result=(value[key]||'').normalize('NFC').trim();if(result.length>max)throw new Error('Eine Ablageangabe ist zu lang.');return result;};
  const group=string('group',80).replace(/\s+/gu,' '),status=value.status??'draft';
  if(typeof status!=='string'||!Object.hasOwn(FILING_STATUSES,status))throw new Error('Der Bearbeitungsstand ist ungültig.');
  const date=key=>{const result=string(key,10);if(result&&!isValidIsoDate(result))throw new Error('Ein Datum in den Ablageangaben ist ungültig.');return result;};
  for(const key of ['awaitingReply','reminderDone'])if(value[key]!=null&&typeof value[key]!=='boolean')throw new Error('Die Erinnerung ist ungültig.');
  const reminderDate=date('reminderDate'),sentDate=date('sentDate');
  return {group,status,sentDate:status==='sent'?sentDate:'',reminderDate,reminderNote:string('reminderNote',2000),awaitingReply:value.awaitingReply===true,reminderDone:Boolean(reminderDate&&value.reminderDone)};
}
export function hasMeaningfulFiling(value) {const f=normalizeFiling(value);return Boolean(f.group||f.status!=='draft'||f.reminderDate||f.reminderNote||f.awaitingReply);}
export function localToday(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
export function reminderState(value,today=localToday()) {
  const f=normalizeFiling(value);
  if(!f.reminderDate)return 'none';if(f.reminderDone)return 'done';return f.reminderDate<today?'overdue':f.reminderDate===today?'today':'upcoming';
}
export function reminderLabel(value,today=localToday()) {
  const f=normalizeFiling(value),state=reminderState(f,today);
  const date=f.reminderDate?new Intl.DateTimeFormat('de-DE').format(new Date(`${f.reminderDate}T12:00:00`)):'';
  return state==='none'?'':state==='done'?'Erinnerung erledigt':state==='today'?'Heute erinnern':state==='overdue'?`Erinnerung seit ${date} fällig`:`Erinnerung am ${date}`;
}
export function setDocumentFiling(document,value,now=new Date().toISOString()) {
  const next=normalizeFiling(value),previous=normalizeFiling(document.filing);
  if(JSON.stringify(next)===JSON.stringify(previous))return false;
  document.filing=next;document.filingUpdatedAt=now;return true;
}
export function filingGroups(documents) {return [...new Set(documents.map(item=>normalizeFiling(item.filing).group).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de-DE'));}
export function dueDocuments(documents,today=localToday()) {return documents.filter(item=>!item.deletedAt&&['today','overdue'].includes(reminderState(item.filing,today)));}
export function activityDate(item){return item.filingUpdatedAt&&item.filingUpdatedAt>item.updatedAt?item.filingUpdatedAt:item.updatedAt;}
const searchText=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('de-DE').replace(/ß/g,'ss');
export function queryDocuments(documents,{view='active',query='',group='',status='',sort=view==='reminders'?'reminder':'updated',dueOnly=false,today=localToday()}={}) {
  const terms=searchText(query).trim().split(/\s+/).filter(Boolean);
  const rows=documents.filter(item=>{
    const f=normalizeFiling(item.filing);
    if(view==='trash'?!item.deletedAt:Boolean(item.deletedAt))return false;
    if(view==='reminders'&&(!f.reminderDate||f.reminderDone))return false;
    if(dueOnly&&!['today','overdue'].includes(reminderState(f,today)))return false;
    if(group==='none'&&f.group)return false;
    if(group.startsWith('group:')&&f.group!==group.slice(6))return false;
    if(status==='waiting'&&!f.awaitingReply)return false;
    if(status&&status!=='waiting'&&f.status!==status)return false;
    const letter=item.letter||{};
    const fields=['recipient','senderName','senderWindowLine','senderStreet','senderCity','senderCountry','senderContact','subject','salutation','bodyText','closing','attachments','customerId','contractId','theirReference','ourReference','place','date'];
    const text=searchText([item.title,...fields.map(key=>letter[key]||''),...(letter.attachmentFiles||[]).map(ref=>ref.name),f.group,f.reminderNote,FILING_STATUSES[f.status]].join(' '));
    return terms.every(term=>text.includes(term));
  });
  const byName=(a,b)=>a.title.localeCompare(b.title,'de-DE');
  return rows.sort((a,b)=>{
    if(sort==='reminder'){const compared=(normalizeFiling(a.filing).reminderDate||'9999-12-31').localeCompare(normalizeFiling(b.filing).reminderDate||'9999-12-31');if(compared)return compared;}
    else if(sort==='name')return byName(a,b);
    else if(sort==='recipient'){const compared=String(a.letter.recipient||'').localeCompare(String(b.letter.recipient||''),'de-DE');if(compared)return compared;}
    else {const compared=(view==='trash'?b.deletedAt:activityDate(b)).localeCompare(view==='trash'?a.deletedAt:activityDate(a));if(compared)return compared;}
    return byName(a,b);
  });
}
