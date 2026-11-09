export const RECIPIENT_KINDS = ['free','street','postbox','international'];
export function senderInformationLines(source = {}) {
  const address = source.layoutMode === 'formA' ? [source.senderStreet, source.senderCity, String(source.senderCountry || '').toLocaleUpperCase('de-DE')] : [];
  return [...address, source.senderContact].filter(value => String(value || '').trim());
}
export function letterInformationRows(source={}) {
  return [
    ...senderInformationLines(source).flatMap(value=>String(value).split(/\r?\n/).filter(line=>line.trim()).map(text=>({text,kind:'sender-info'}))),
    ...[['Kundennummer',source.customerId],['Vertragsnummer',source.contractId],['Ihr Zeichen',source.theirReference],['Unser Zeichen',source.ourReference]].filter(([,value])=>String(value||'').trim()).map(([label,value])=>({text:`${label}  ${value}`,kind:'reference'})),
  ];
}
const text=value=>value==null?'':String(value);
const compact=value=>text(value).replace(/\s+/gu,' ').trim();
export function normalizeAddressFields(source = {}) {
  const line=text(source.senderWindowLine);
  const senderWindowMode=source.senderWindowMode==null||source.senderWindowMode===''?(line.trim()?'manual':'auto'):source.senderWindowMode;
  if(!['auto','manual'].includes(senderWindowMode))throw new Error('Die Einstellung für die Absenderzeile ist ungültig.');
  const senderCountry=compact(source.senderCountry);
  if(senderCountry.length>80 || (source.senderCountry!=null&&typeof source.senderCountry!=='string'))throw new Error('Das Land des Absenders ist ungültig.');
  const recipientAddressKind=source.recipientAddressKind??'free';
  if(!RECIPIENT_KINDS.includes(recipientAddressKind))throw new Error('Die Anschriftart ist ungültig.');
  const fields={senderWindowMode,senderCountry,recipientAddressKind};
  return {...fields,senderWindowLine:senderWindowMode==='auto'?buildSenderLine({...source,...fields}):line};
}
export function buildSenderLine(source = {}) {
  return [text(source.senderName).split(/\r?\n/)[0],source.senderStreet,source.senderCity,source.senderCountry?text(source.senderCountry).toLocaleUpperCase('de-DE'):''].map(compact).filter(Boolean).join(' · ');
}
export function effectiveSenderLine(source) { return normalizeAddressFields(source).senderWindowLine; }
export function buildRecipientAddress(fields) {
  const kind=fields.kind||'street';
  if(!['street','postbox','international'].includes(kind))throw new Error('Bitte eine Anschriftart auswählen.');
  const name=compact(fields.name),addition=text(fields.addition).split(/\r?\n/).map(compact).filter(Boolean);
  let route=compact(fields.route);
  if(!name)throw new Error('Bitte den Namen oder die Organisation ergänzen.');
  if(!route)throw new Error(kind==='postbox'?'Bitte die Postfachnummer ergänzen.':'Bitte die Straße oder die Zustellzeile ergänzen.');
  if(kind==='postbox'){
    const number=route.replace(/^Postfach\s*/iu,'').trim();
    if(!number)throw new Error('Bitte die Postfachnummer ergänzen.');
    route='Postfach '+number;
  }
  let locality,country='';
  if(kind==='international'){
    locality=compact(fields.locality).toLocaleUpperCase('de-DE');country=compact(fields.country).toLocaleUpperCase('de-DE');
    if(!locality)throw new Error('Bitte die Ortszeile im Zielland ergänzen.');
    if(!country)throw new Error('Bitte das Zielland ergänzen.');
  }else{
    const postal=compact(fields.postalCode),city=compact(fields.city);
    if(!/^\d{5}$/.test(postal))throw new Error('Bitte die fünfstellige Postleitzahl ergänzen. Für Auslandsanschriften „Ausland“ wählen.');
    if(!city)throw new Error('Bitte den Ort ergänzen.');
    locality=postal+' '+city;
  }
  return [name,...addition,route,locality,country].filter(Boolean).join('\n');
}
// Only prefill addresses with a recognizable line structure. Applying the
// helper is always explicit; opening it never changes free-form text.
export function splitRecipientAddress(value,kind='free') {
  const lines=text(value).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if(kind==='international'&&lines.length>=4) {
    return {kind,name:lines[0],addition:lines.slice(1,-3).join('\n'),route:lines.at(-3),locality:lines.at(-2),country:lines.at(-1)};
  }
  const locality=lines.at(-1)?.match(/^(\d{5})\s+(.+)$/u);
  if(lines.length<3||!locality)return null;
  const route=lines.at(-2),postbox=/^Postfach\s+\S/iu.test(route);
  return {kind:postbox?'postbox':'street',name:lines[0],addition:lines.slice(1,-2).join('\n'),route:postbox?route.replace(/^Postfach\s+/iu,''):route,postalCode:locality[1],city:locality[2]};
}
export function addressHint(kind) {
  return ({free:'Name, Straße oder Postfach und Ort untereinander eintragen. Bei Auslandspost das Zielland in die letzte Zeile setzen.',street:'Name, Straße und Hausnummer sowie Postleitzahl und Ort jeweils in einer Zeile. Ohne Leerzeilen.',postbox:'Die Postfachnummer steht anstelle von Straße und Hausnummer. Name, Postfach und Ort ohne Leerzeilen eintragen.',international:'Die Ortszeile nach den Regeln des Ziellands schreiben. Ort und Zielland in Großbuchstaben; das Zielland steht in der letzten Zeile. Keine Länderkürzel vor der Postleitzahl.'})[kind]||'';
}
export function addressSearch(items,query) {
  const normalize=value=>text(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('de-DE').replace(/ß/g,'ss');
  const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
  return items.filter(item=>terms.every(term=>normalize(Object.values(item).join(' ')).includes(term)));
}
