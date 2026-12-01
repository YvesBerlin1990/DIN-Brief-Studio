import {normalizeAddressFields,buildRecipientAddress,splitRecipientAddress,addressSearch} from '../letter/address-tools.js';

export function createAddressTools({getState,getDocumentId,commit,getSenders,getRecipients,fillSelect,useSender,useRecipient,goToWriting}) {
  const el=id=>document.getElementById(id);
  const fields={name:'addressBuilderName',addition:'addressBuilderAddition',route:'addressBuilderRoute',postalCode:'addressBuilderPostal',city:'addressBuilderCity',locality:'addressBuilderLocality',country:'addressBuilderCountry'};
  let key=null,role='recipient',bookRole='recipient';

  function chooseTab(attribute,selected,focus=false) {
    for(const tab of document.querySelectorAll('['+attribute+']')) {
      const active=tab.getAttribute(attribute)===selected;
      tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;
      el(tab.getAttribute('aria-controls')).hidden=!active;
      if(active&&focus)tab.focus();
    }
  }
  function show(selected,focus=false) {
    role=selected;chooseTab('data-address-tab',role,focus);
    el('addressContinue').textContent=role==='recipient'?'Weiter zum Absender':'Weiter zum Schreiben';
  }
  function showBook(selected,focus=false) {bookRole=selected;chooseTab('data-book-tab',bookRole,focus);}
  for(const [attribute,select] of [['data-address-tab',show],['data-book-tab',showBook]]) {
    const tabs=[...document.querySelectorAll('['+attribute+']')];
    for(const tab of tabs) {
      tab.addEventListener('click',()=>select(tab.getAttribute(attribute)));
      tab.addEventListener('keydown',event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
        event.preventDefault();
        const index=tabs.indexOf(tab),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
        select(tabs[next].getAttribute(attribute),true);
      });
    }
  }
  el('addressContinue').addEventListener('click',()=>{
    if(role==='recipient'){show('sender');el('senderAddressName').focus();}
    else goToWriting();
  });

  function builderValues(){return {kind:el('addressBuilderKind').value,...Object.fromEntries(Object.entries(fields).map(([name,id])=>[name,el(id).value]))};}
  function preview(){
    const kind=el('addressBuilderKind').value;
    el('addressBuilderDomestic').hidden=kind==='international';el('addressBuilderInternational').hidden=kind!=='international';
    el('addressBuilderRouteLabel').textContent=kind==='postbox'?'Postfachnummer':kind==='international'?'Straße, Postfach oder Zustellzeile':'Straße und Hausnummer';
    el('addressBuilderRoute').placeholder=kind==='postbox'?'Zum Beispiel: 10 64 38':'';
    try{el('addressBuilderPreview').textContent=buildRecipientAddress(builderValues());el('addressBuilderPreviewArea').hidden=false;}
    catch{el('addressBuilderPreviewArea').hidden=true;}
  }
  for(const id of [...Object.values(fields),'addressBuilderKind'])el(id).addEventListener('input',()=>{el('addressBuilderError').hidden=true;preview();});
  el('openAddressBuilder').addEventListener('click',()=>{
    const state=getState(),parsed=splitRecipientAddress(state.recipient,state.recipientAddressKind);
    for(const [name,id] of Object.entries(fields))el(id).value=parsed?.[name]||'';
    el('addressBuilderKind').value=parsed?.kind||(state.recipientAddressKind==='free'?'street':state.recipientAddressKind);
    el('addressBuilder').querySelector('.panel-intro').textContent=state.recipient.trim()&&!parsed?'Die vorhandene Adresse lässt sich nicht sicher aufteilen. Du kannst hier eine neue zusammensetzen. Sie wird erst mit „Adresse übernehmen“ ersetzt.':'Deine bisherige Adresse bleibt erhalten, bis du „Adresse übernehmen“ wählst.';
    el('addressBuilder').querySelector('details').open=Boolean(parsed?.addition);
    el('addressBuilderError').hidden=true;preview();el('addressBuilderDialog').showModal();el('addressBuilderName').focus();
  });
  el('addressBuilderForm').addEventListener('submit',event=>{
    event.preventDefault();
    try{
      const recipient=buildRecipientAddress(builderValues());
      commit({recipient,recipientAddressKind:el('addressBuilderKind').value},'Vor dem Übernehmen einer Anschrift');
      el('addressBuilderDialog').close();el('recipient').focus();
    }catch(error){el('addressBuilderError').textContent=error.message;el('addressBuilderError').hidden=false;el('addressBuilderError').scrollIntoView({block:'nearest'});}
  });
  el('recipientAddressKind').addEventListener('change',()=>commit({recipientAddressKind:el('recipientAddressKind').value}));
  el('senderAddressName').addEventListener('input',()=>commit({senderName:el('senderAddressName').value}));
  el('senderCountry').addEventListener('input',()=>commit({senderCountry:el('senderCountry').value}));
  for(const id of ['senderAddressName','senderCountry','senderWindowLine'])el(id).addEventListener('blur',()=>sync());
  el('senderWindowAutomatic').addEventListener('change',()=>commit({senderWindowMode:el('senderWindowAutomatic').checked?'auto':'manual'},'Vor dem Ändern der Absenderzeile'));
  el('quickSender').addEventListener('change',()=>{if(el('quickSender').value)useSender(el('quickSender').value);});
  el('quickRecipient').addEventListener('change',()=>{if(el('quickRecipient').value)useRecipient(el('quickRecipient').value);});

  function refreshBook(){
    fillSelect(el('senderProfile'),addressSearch(getSenders(),el('senderProfileSearch').value),'Absender auswählen');
    fillSelect(el('recipientEntry'),addressSearch(getRecipients(),el('recipientEntrySearch').value),'Empfänger auswählen');
    fillSelect(el('quickSender'),getSenders(),'Absender auswählen');
    fillSelect(el('quickRecipient'),getRecipients(),'Empfänger auswählen');
    el('quickSenderField').hidden=true;el('quickRecipientField').hidden=true;
    sync();
  }
  el('senderProfileSearch').addEventListener('input',refreshBook);el('recipientEntrySearch').addEventListener('input',refreshBook);
  for(const id of ['senderProfile','recipientEntry'])el(id).addEventListener('change',sync);
  function sync(){
    const state=getState(),next=getDocumentId();
    if(key!==next){key=next;if(el('addressBuilderDialog').open)el('addressBuilderDialog').close();show('recipient');el('senderAdditionalOptions').open=false;el('senderWindowOptions').open=false;}
    // Während der Eingabe nicht zurückschreiben, sonst gehen z. B. Leerzeichen zwischen zwei Wörtern verloren.
    for(const [id,value] of [['senderAddressName',state.senderName],['senderCountry',state.senderCountry],['senderWindowLine',state.senderWindowLine]])if(el(id).value!==value&&document.activeElement!==el(id))el(id).value=value;
    el('recipientAddressKind').value=state.recipientAddressKind;
    el('senderWindowAutomatic').checked=state.senderWindowMode==='auto';
    el('senderWindowModeLabel').textContent=state.senderWindowMode==='auto'?'Automatisch':'Eigener Text';
    el('senderAdditionalCount').textContent=[state.senderContact&&'Kontakt',state.senderCountry&&state.senderCountry].filter(Boolean).join(' · ');
    el('senderWindowHint').textContent=state.senderWindowMode==='auto'?'Du kannst den Text auch selbst ändern. Dann bleibt deine eigene Fassung erhalten.':'Dein eigener Text wird verwendet. Setze das Häkchen, um wieder deine Adresse zu verwenden.';
    el('recipientHint').textContent='Diese Adresse steht so auf deinem Brief.';
    const senderKeys=['senderName','senderStreet','senderCity','senderContact','senderCountry','senderWindowMode','senderWindowLine'];
    el('quickSender').value=getSenders().find(item=>{const normalized={...item,...normalizeAddressFields(item)};return senderKeys.every(name=>(normalized[name]||'')===(state[name]||''));})?.id||'';
    el('quickRecipient').value=getRecipients().find(item=>['recipient','customerId','contractId','theirReference','ourReference'].every(name=>(item[name]||'')===(state[name]||''))&&(item.recipientAddressKind||'free')===state.recipientAddressKind)?.id||'';
    el('bookRecipientPreview').textContent=state.recipient.trim()||'Noch keine Empfängeradresse eingetragen.';
    el('bookSenderPreview').textContent=[state.senderName,state.senderStreet,state.senderCity,state.senderCountry,state.senderContact].filter(Boolean).join('\n')||'Noch keine Absenderadresse eingetragen.';
    el('deleteSenderProfile').disabled=!el('senderProfile').value;el('deleteRecipientEntry').disabled=!el('recipientEntry').value;
  }
  return {sync,refreshBook,show,prepareBook(){showBook(role);sync();},reset(){key=null;}};
}

