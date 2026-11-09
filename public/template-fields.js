import {normalizeBodyDocument,bodyDocumentText} from './letter-text.js';

const definitions=[
  {field:'customerId',label:'Kundennummer',aliases:['kundennummer','kundennr','mitgliedsnummer']},
  {field:'contractId',label:'Vertragsnummer',aliases:['vertragsnummer','vertragsnr','vorgangsnummer']},
  {field:'theirReference',label:'Aktenzeichen des Empfängers',aliases:['aktenzeichen','ihrzeichen','ihreaktenzeichen','vorgangszeichen']},
  {field:'ourReference',label:'Dein Aktenzeichen',aliases:['unserzeichen','meinaktenzeichen','eigenesaktenzeichen']},
];
const tokenPattern=()=>/\[([^\]\n]{1,100})\]/gu;
const normalize=name=>name.toLocaleLowerCase('de-DE').replace(/[\s.\-_]/gu,'');
function values(source){
  const result=new Map();
  for(const definition of definitions){
    const value=String(source?.[definition.field]||'').trim().replace(/\r?\n/g,' ');
    if(!value||tokenPattern().test(value))continue;
    for(const alias of definition.aliases)result.set(alias,{sourceField:definition.field,label:definition.label,value});
  }
  return result;
}

export function findKnownTemplateFields(letter,source=letter){
  const available=values(source),changes=[];
  for(const field of ['subject','salutation','bodyText','closing'])for(const match of String(letter[field]||'').matchAll(tokenPattern())){
    const known=available.get(normalize(match[1]));
    if(known)changes.push({field,placeholder:match[0],from:match.index,to:match.index+match[0].length,...known});
  }
  return changes;
}

export function fillTemplateFields(letter,source=letter){
  const changes=findKnownTemplateFields(letter,source);
  const result={...letter};
  const available=values(source);
  const replace=text=>String(text||'').replace(tokenPattern(),(token,label)=>available.get(normalize(label))?.value??token);
  for(const field of ['subject','salutation','closing'])if(field in letter)result[field]=replace(letter[field]);
  const document=normalizeBodyDocument(letter.bodyDocument,letter.bodyText||'');
  const visit=node=>{
    if(node.type!=='paragraph')return node.content?{...node,content:node.content.map(visit)}:node;
    let position=0;
    const pieces=(node.content||[]).map(child=>{const length=child.type==='hard_break'?1:child.text.length;const piece={node:child,from:position,to:position+length};position+=length;return piece;});
    const text=pieces.map(piece=>piece.node.type==='hard_break'?'\n':piece.node.text).join('');
    const matches=[...text.matchAll(tokenPattern())].map(match=>({from:match.index,to:match.index+match[0].length,known:available.get(normalize(match[1]))})).filter(match=>match.known);
    if(!matches.length)return node;
    const slice=(from,to)=>pieces.flatMap(piece=>{
      const start=Math.max(from,piece.from),end=Math.min(to,piece.to);
      if(start>=end)return [];
      return [piece.node.type==='hard_break'?{...piece.node}:{...piece.node,text:piece.node.text.slice(start-piece.from,end-piece.from)}];
    });
    const content=[];let cursor=0;
    for(const match of matches){
      content.push(...slice(cursor,match.from));
      const marks=pieces.find(piece=>piece.from<=match.from&&piece.to>match.from)?.node.marks;
      content.push({type:'text',text:match.known.value,...(marks?{marks}:{} )});cursor=match.to;
    }
    content.push(...slice(cursor,text.length));return {...node,content};
  };
  result.bodyDocument=visit(document);result.bodyText=bodyDocumentText(result.bodyDocument);
  return {letter:result,changes};
}
