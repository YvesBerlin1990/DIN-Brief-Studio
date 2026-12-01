import {normalizeFiling,FILING_STATUSES,localToday,reminderLabel,dueDocuments,filingGroups,hasMeaningfulFiling} from '../library/document-filing.js';
export function createFilingTools({getDocuments,getActiveDocumentId,beforeOpen,save,onFiltersChanged,onResetFilters=()=>{},onOpenReminders,setStatus}) {
  const el=id=>document.getElementById(id);let documentId='',groupsKey='',lastDay=localToday();
  const controls={group:'filingGroup',status:'filingStatus',sentDate:'filingSentDate',reminderDate:'filingReminderDate',reminderNote:'filingReminderNote',awaitingReply:'filingAwaitingReply',reminderDone:'filingReminderDone'};
  function read(){return normalizeFiling(Object.fromEntries(Object.entries(controls).map(([key,id])=>[key,['awaitingReply','reminderDone'].includes(key)?el(id).checked:el(id).value])));}
  function conditional(){el('filingSentDateField').hidden=el('filingStatus').value!=='sent';el('filingReminderDone').disabled=!el('filingReminderDate').value;if(!el('filingReminderDate').value)el('filingReminderDone').checked=false;}
  el('filingStatus').addEventListener('change',()=>{if(el('filingStatus').value==='sent'&&!el('filingSentDate').value)el('filingSentDate').value=localToday();conditional();});
  el('filingReminderDate').addEventListener('input',()=>{el('filingReminderDone').checked=false;conditional();});
  el('filingForm').addEventListener('submit',async event=>{
    event.preventDefault();const item=getDocuments().find(item=>item.id===documentId&&!item.deletedAt);if(!item)return;
    el('saveFiling').disabled=true;
    try{await save(item,read());el('filingDialog').close();refresh();setStatus('Ablage gespeichert');}
    catch(error){el('filingError').textContent=error.message||'Die Ablage konnte nicht gespeichert werden.';el('filingError').hidden=false;}
    finally{el('saveFiling').disabled=false;}
  });
  function open(id){
    beforeOpen();const item=getDocuments().find(item=>item.id===id&&!item.deletedAt);if(!item)return;
    documentId=id;el('filingDocumentName').textContent=item.title;const filing=normalizeFiling(item.filing);
    for(const [key,id] of Object.entries(controls))if(['awaitingReply','reminderDone'].includes(key))el(id).checked=filing[key];else el(id).value=filing[key];
    el('filingReminderOptions').open=Boolean(filing.reminderDate||filing.reminderNote||filing.awaitingReply);el('filingError').hidden=true;conditional();refresh();el('filingDialog').showModal();
  }
  function filters(){return {query:el('librarySearch').value,group:el('libraryGroupFilter').value,status:el('libraryStatusFilter').value,sort:el('librarySort').value};}
  for(const id of ['libraryGroupFilter','libraryStatusFilter','librarySort'])el(id).addEventListener('change',onFiltersChanged);
  function resetFilters(){el('librarySearch').value='';el('libraryGroupFilter').value='';el('libraryStatusFilter').value='';el('librarySort').value='updated';onResetFilters();onFiltersChanged();}
  el('resetLibraryFilters').addEventListener('click',resetFilters);
  el('openDocumentFiling').addEventListener('click',()=>open(getActiveDocumentId()));
  el('openDueReminders').addEventListener('click',()=>onOpenReminders(true));
  function refresh(){
    const documents=getDocuments(),groups=filingGroups(documents),next=JSON.stringify(groups);
    if(next!==groupsKey){groupsKey=next;const selected=el('libraryGroupFilter').value;el('libraryGroupFilter').replaceChildren(new Option('Alle Gruppen',''),new Option('Ohne Gruppe','none'));el('filingGroupSuggestions').replaceChildren();for(const group of groups){el('libraryGroupFilter').add(new Option(group,'group:'+group));el('filingGroupSuggestions').append(new Option(group,group));}if([...el('libraryGroupFilter').options].some(option=>option.value===selected))el('libraryGroupFilter').value=selected;}
    const active=documents.find(item=>item.id===getActiveDocumentId()&&!item.deletedAt),filing=normalizeFiling(active?.filing);
    el('activeFilingSummary').hidden=!hasMeaningfulFiling(filing);el('activeFilingSummary').textContent=[filing.group,FILING_STATUSES[filing.status],reminderLabel(filing),filing.awaitingReply?'Antwort steht noch aus':''].filter(Boolean).join(' · ');
    const due=dueDocuments(documents).length;el('openDueReminders').hidden=!due;el('openDueReminders').textContent=`${due} ${due===1?'Erinnerung fällig':'Erinnerungen fällig'}`;
  }
  const checkDay=()=>{const today=localToday();if(today!==lastDay){lastDay=today;refresh();onFiltersChanged();}};
  window.addEventListener('focus',checkDay);document.addEventListener('visibilitychange',checkDay);window.setInterval(checkDay,60000);
  return {open,refresh,filters,resetFilters};
}
