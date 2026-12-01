import { fitSingleLine } from '../letter/letter-layout.js';
export const ASSET_FILE_LIMIT = 20 * 1024 * 1024;
export const ATTACHMENT_TOTAL_LIMIT = 50 * 1024 * 1024;
export const ARCHIVE_LIMIT = 128 * 1024 * 1024;
export const ASSET_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const assetIdValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function normalizeAssetRef(value, imageOnly = false) {
  if (value == null) return null;
  if (!record(value) || !assetIdValid(value.id) || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 240 || /[\x00-\x1f\\/]/.test(value.name) || !ASSET_TYPES.includes(value.type) || (imageOnly && value.type === 'application/pdf') || !Number.isInteger(value.size) || value.size < 1 || value.size > ASSET_FILE_LIMIT) throw new Error('Ungültige Angaben zu einer Anlagendatei oder einem Bild.');
  const ref = {id:value.id,name:value.name,type:value.type,size:value.size};
  if(/[<>:"|?*]/.test(ref.name)||/[ .]$/.test(ref.name)||!(ref.type==='application/pdf'?/\.pdf$/i:ref.type==='image/png'?/\.png$/i:/\.jpe?g$/i).test(ref.name))throw new Error('Ein gespeicherter Dateiname passt nicht zum Dateiformat.');
  if(value.type === 'application/pdf') {
    if(!Number.isInteger(value.pages) || value.pages < 1 || value.pages > 1000) throw new Error('Ungültige Seitenzahl einer Anlagendatei.');
    ref.pages=value.pages;
  } else {
    if(!Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 1 || value.height < 1 || value.width * value.height > 24000000) throw new Error('Das Bild ist zu groß oder seine Größe ist ungültig.');
    ref.width=value.width;ref.height=value.height;
  }
  return ref;
}

export function normalizeLetterhead(value = {}) {
  const source=record(value)?value:{};
  if(source.enabled!==undefined&&typeof source.enabled!=='boolean')throw new Error('Die Angaben zum Briefkopf sind ungültig.');
  const text=(key,max)=>{const result=String(source[key]??'').trim();if(result.length>max || (key!=='footer' && /[\r\n]/.test(result)))throw new Error('Eine Angabe im Briefkopf ist zu lang.');return result;};
  const footer=text('footer',360);
  if(footer.split(/\r?\n/).length>2)throw new Error('Die Fußzeile darf höchstens zwei Zeilen enthalten.');
  return {enabled:source.enabled===true,title:text('title',100),subtitle:text('subtitle',140),contact:text('contact',180),footer,logo:normalizeAssetRef(source.logo,true)};
}

export function normalizeDocumentExtras(source = {}) {
  if(source.attachmentFiles!==undefined && !Array.isArray(source.attachmentFiles))throw new Error('Die Liste der Anlagendateien ist ungültig.');
  const attachmentFiles=(source.attachmentFiles||[]).map(ref=>normalizeAssetRef(ref));
  if(attachmentFiles.length>20 || attachmentFiles.some(ref=>!ref) || attachmentFiles.reduce((sum,ref)=>sum+ref.size,0)>ATTACHMENT_TOTAL_LIMIT)throw new Error('Pro Brief sind höchstens 20 Anlagendateien mit zusammen 50 MB möglich.');
  return {attachmentFiles,includeAttachmentFiles:source.includeAttachmentFiles!==false,letterhead:normalizeLetterhead(source.letterhead),signatureImage:normalizeAssetRef(source.signatureImage,true),signatureWidthMm:[35,45,55].includes(Number(source.signatureWidthMm))?Number(source.signatureWidthMm):45};
}

export const LETTERHEAD_LIMIT = 100;
export function normalizeLetterheads(value = []) {
  if(!Array.isArray(value) || value.length>LETTERHEAD_LIMIT)throw new Error('Die Briefkopf-Vorlagen sind ungültig.');
  const result=value.map(item=>{if(!record(item)||typeof item.id!=='string'||typeof item.name!=='string'||!item.name.trim()||item.name.length>100)throw new Error('Eine Briefkopf-Vorlage ist ungültig.');return {id:item.id,name:item.name,letterhead:normalizeLetterhead(item.letterhead)};});
  if(new Set(result.map(item=>item.id)).size!==result.length)throw new Error('Die Briefkopf-Vorlagen enthalten doppelte Einträge.');
  return result;
}

// Gespeicherte Briefköpfe tolerant lesen: Gültige bleiben erhalten, der Rest wird zum Aufbewahren gemeldet.
export function readStoredLetterheads(value) {
  if(!Array.isArray(value))return {letterheads:[],rejected:value==null?[]:[value]};
  const letterheads=[],rejected=[],ids=new Set();
  for(const item of value){
    try{const [entry]=normalizeLetterheads([item]);if(letterheads.length>=LETTERHEAD_LIMIT){rejected.push(item);continue;}if(ids.has(entry.id))entry.id=crypto.randomUUID();ids.add(entry.id);letterheads.push(entry);}
    catch{rejected.push(item);}
  }
  return {letterheads,rejected};
}

export function letterAssetRefs(letter) {
  const extras=normalizeDocumentExtras(letter);
  return [...extras.attachmentFiles,extras.letterhead.logo,extras.signatureImage].filter(Boolean);
}

export function workspaceAssetRefs(documents, letterheads = []) {
  const refs=documents.flatMap(item=>[...letterAssetRefs(item.letter),...(item.revisions||[]).flatMap(version=>letterAssetRefs(version.letter))]);
  for(const template of normalizeLetterheads(letterheads))if(template.letterhead.logo)refs.push(template.letterhead.logo);
  const unique=new Map();
  for(const ref of refs){const previous=unique.get(ref.id);if(previous&&['type','size','width','height','pages'].some(key=>previous[key]!==ref[key]))throw new Error('Die Angaben zu einer gespeicherten Datei widersprechen sich.');unique.set(ref.id,ref);}
  return [...unique.values()];
}

export function sniffAssetType(bytes) {
  if(bytes.length>=5 && String.fromCharCode(...bytes.subarray(0,5))==='%PDF-')return 'application/pdf';
  if(bytes.length>=24 && [137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return 'image/png';
  if(bytes.length>=4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255)return 'image/jpeg';
  throw new Error('Bitte eine PDF-Datei oder ein Bild als PNG oder JPG wählen.');
}

export function imageSize(bytes, type) {
  if(type==='image/png'){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return {width:view.getUint32(16),height:view.getUint32(20)};
  }
  for(let offset=2;offset+9<bytes.length;){
    if(bytes[offset]!==255){offset++;continue;}
    const marker=bytes[offset+1];offset+=2;
    if(marker===216 || marker===217 || marker===1 || (marker>=208&&marker<=215))continue;
    if(offset+2>bytes.length)break;
    const length=bytes[offset]*256+bytes[offset+1];
    if(length<2 || offset+length>bytes.length)break;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker))return {width:bytes[offset+5]*256+bytes[offset+6],height:bytes[offset+3]*256+bytes[offset+4]};
    offset+=length;
  }
  throw new Error('Das Bild konnte nicht gelesen werden.');
}

export function bytesToBase64(bytes) {
  let binary='';for(let start=0;start<bytes.length;start+=32768)binary+=String.fromCharCode(...bytes.subarray(start,start+32768));return btoa(binary);
}
export function base64ToBytes(value) {
  if(typeof value!=='string'||value.length>Math.ceil(ASSET_FILE_LIMIT/3)*4||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw new Error('Eine gespeicherte Datei ist beschädigt.');
  const raw=atob(value),bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
  if(!bytes.length || bytes.length>ASSET_FILE_LIMIT || bytesToBase64(bytes)!==value)throw new Error('Eine gespeicherte Datei ist beschädigt.');
  return bytes;
}
export async function hashAsset(bytes) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join(''); }
export function fitImage(width,height,maxWidthMm,maxHeightMm) { const scale=Math.min(maxWidthMm/width,maxHeightMm/height);return {widthMm:width*scale,heightMm:height*scale}; }
export function headerGeometry(mode) { return mode==='formA'?{topMm:4,titleSize:14,subtitleSize:9,contactSize:9,lineHeightMm:3.2,logoHeightMm:12}:{topMm:12,titleSize:18,subtitleSize:10.5,contactSize:9.5,lineHeightMm:4,logoHeightMm:20}; }

export function letterheadLayout(value,mode,measure,logoSize) {
  const head=normalizeLetterhead(value),geometry=headerGeometry(mode);
  const logo=head.logo?fitImage(logoSize?.width||head.logo.width,logoSize?.height||head.logo.height,32,geometry.logoHeightMm):null;
  const widthMm=165-(logo?logo.widthMm+8:0),rows=[];
  let topMm=geometry.topMm;
  for(const [key,size] of [['title',geometry.titleSize],['subtitle',geometry.subtitleSize],['contact',geometry.contactSize]]){
    if(!head[key])continue;
    const fit=fitSingleLine(head[key],{widthMm,maxPt:size,minPt:9,measure,bold:key==='title'});
    if(!fit.fits)throw new Error('Eine Zeile im Briefkopf ist zu lang. Bitte kürzen.');
    rows.push({text:head[key],topMm,fontSizePt:fit.fontSizePt,bold:key==='title'});
    topMm+=Math.max(geometry.lineHeightMm,fit.fontSizePt*25.4/72+0.3);
  }
  const footer=head.footer?head.footer.split(/\r?\n/).map(text=>{const fit=fitSingleLine(text,{widthMm:165,maxPt:9,minPt:9,measure});if(!fit.fits)throw new Error('Eine Zeile in der Fußzeile ist zu lang. Bitte kürzen oder auf zwei Zeilen verteilen.');return text;}):[];
  return {rows,logo:logo?{...logo,xMm:190-logo.widthMm,topMm:geometry.topMm}:null,footer};
}

export function signatureLayout(state,imageSize) {
  const image=state.signatureImage;
  if(!image)return null;
  const gap=Number(state.verticalSpacing?.closingSignature)||22;
  return {...fitImage(imageSize?.width||image.width,imageSize?.height||image.height,[35,45,55].includes(Number(state.signatureWidthMm))?Number(state.signatureWidthMm):45,Math.min(20,Math.max(4,gap-4))),offsetTopMm:-gap+2};
}
