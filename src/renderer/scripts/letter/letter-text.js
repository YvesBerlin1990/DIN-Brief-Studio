export const TEXT_FONTS = Object.freeze({
  sans: { label: 'Source Sans 3', family: 'Source Sans 3', file: 'source-sans-3' },
  serif: { label: 'Source Serif 4', family: 'Source Serif 4', file: 'source-serif-4' },
});
export const TEXT_SIZES = Object.freeze([11, 12, 13, 14, 16]);
// Höchstens so viele Listenebenen werden gedruckt (oberste Liste mitgezählt).
// Tiefer verschachtelte Listen werden in Vorschau, PDF und Word auf dieser
// Ebene dargestellt, statt die Formatierung zu verwerfen.
export const MAX_LIST_DEPTH = 4;
// Mindestbreite der Spalte für Aufzählungszeichen und Nummern. Breitere
// Nummern („10.“ bei 16 pt, „9999.“) verbreitern die Spalte ihrer Liste.
export const LIST_MARKER_MIN_MM = 7;
const LIST_MARKER_GAP_MM = 1.5;
// Schutz gegen manipulierte Dateien; echte Listen erreichen diese Tiefe nie.
const MAX_STRUCTURE_DEPTH = 200;
const MM_PER_PT = 25.4 / 72;

export function normalizeTypography(state = {}) {
  const font = Object.hasOwn(TEXT_FONTS, state.bodyFont) ? state.bodyFont : 'sans';
  const size = Number(state.bodyFontSize);
  return { font, fontSizePt: TEXT_SIZES.includes(size) ? size : 11, lineHeightFactor:font==='serif'?1.45:1.35, ...TEXT_FONTS[font] };
}

// Windows- (\r\n) und alte Mac-Zeilenenden (\r) werden zu \n.
export function normalizeLineBreaks(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

export function bodyDocumentFromText(value) {
  const paragraphs = normalizeLineBreaks(value).split(/\n[ \t]*\n/);
  return { type: 'doc', content: paragraphs.map(paragraph => ({
    type: 'paragraph', content: paragraph.split('\n').flatMap((text, index) => [
      ...(index ? [{ type: 'hard_break' }] : []), ...(text ? [{ type: 'text', text }] : []),
    ]),
  })) };
}

export function normalizeBodyDocument(value, plainText) {
  let count = 0;
  const clean = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || ++count > 20000 || depth > MAX_STRUCTURE_DEPTH) throw new Error('Invalid document');
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || !node.text) throw new Error('Invalid text');
      const marks = [...new Set((Array.isArray(node.marks) ? node.marks : []).map(mark => mark?.type).filter(type => ['strong', 'em'].includes(type)))].sort().map(type => ({ type }));
      return { type: 'text', text: node.text, ...(marks.length ? { marks } : {}) };
    }
    if (node.type === 'hard_break') return { type: 'hard_break' };
    if (!['doc','paragraph','bullet_list','ordered_list','list_item'].includes(node.type)) throw new Error('Invalid node');
    const content = (Array.isArray(node.content) ? node.content : []).map(child => clean(child, depth + 1));
    const allowed = node.type === 'paragraph' ? ['text','hard_break'] : ['bullet_list','ordered_list'].includes(node.type) ? ['list_item'] : ['paragraph','bullet_list','ordered_list'];
    if (content.some(child => !allowed.includes(child.type))) throw new Error('Invalid children');
    if (node.type !== 'paragraph' && !content.length) content.push(node.type.endsWith('_list') ? {type:'list_item',content:[{type:'paragraph',content:[]}]} : {type:'paragraph',content:[]});
    if (node.type === 'list_item' && content[0]?.type !== 'paragraph') content.unshift({type:'paragraph',content:[]});
    const order = Math.max(1, Math.min(9999, Math.trunc(Number(node.attrs?.order) || 1)));
    return { type:node.type, ...(node.type === 'ordered_list' ? {attrs:{order}} : {}), content };
  };
  try {
    if (value?.type !== 'doc') throw new Error('Missing document');
    const document = clean(value);
    if (plainText !== undefined && normalizeLineBreaks(bodyDocumentText(document)) !== normalizeLineBreaks(plainText)) throw new Error('Stale formatting');
    return document;
  } catch { return bodyDocumentFromText(plainText ?? ''); }
}

// Schätzung für Aufrufer ohne echte Schriftmetrik (nur Notbehelf).
const estimateMarkerPt = (text, fontSizePt) => Array.from(String(text)).reduce((sum, character) => sum + (/[.,]/.test(character) ? 0.27 : 0.55), 0) * fontSizePt;

// Breite der Markerspalte einer Liste in mm: breitestes Zeichen der Liste plus
// Abstand, mindestens LIST_MARKER_MIN_MM. Dieselbe Breite gilt für den
// Zeilenumbruch, die PDF-Ausgabe, die Vorschau und den Word-Einzug.
export function listMarkerWidthMm(labels, options = {}) {
  const fontSizePt = Number(options.fontSizePt) || 11;
  const measure = options.measure || estimateMarkerPt;
  const widest = Math.max(0, ...[...new Set(labels)].map(label => Number(measure(label, fontSizePt, {})) || 0));
  return Math.max(LIST_MARKER_MIN_MM, Math.ceil((widest * MM_PER_PT + LIST_MARKER_GAP_MM) * 100) / 100);
}

// options.measure(text, fontSizePt, run) liefert Punkte; options.fontSizePt die Textgröße.
export function bodyBlocks(document, options = {}) {
  const blocks = [];
  let listCounter = 0;
  const runs = paragraph => (paragraph.content || []).map(node => node.type === 'hard_break' ? { text:'\n' } : {
    text:node.text || '', bold:Boolean(node.marks?.some(mark => mark.type === 'strong')), italic:Boolean(node.marks?.some(mark => mark.type === 'em')),
  });
  // depth ist die echte Verschachtelung (für den Klartext), level die gedruckte
  // Ebene (höchstens MAX_LIST_DEPTH - 1). Zu tiefe Listen bleiben auf der
  // letzten Ebene und übernehmen deren Einzug.
  const visit = (nodes, depth = 0, list = null, indent = 0, bases = []) => {
    for (const node of nodes || []) {
      if (node.type === 'paragraph') blocks.push({ runs:runs(node), marker:list?.marker || '', indentMm:list ? indent : 0, markerMm:list ? list.markerMm : 0, list:Boolean(list), listId:list?.id, listType:list?.type, listStart:list?.start, depth, level:list ? list.level : 0 });
      else if (node.type === 'bullet_list' || node.type === 'ordered_list') {
        const level = Math.min(depth, MAX_LIST_DEPTH - 1);
        const base = depth < MAX_LIST_DEPTH ? indent : bases[level] ?? indent;
        const nextBases = [...bases.slice(0, level), base];
        let order = Number(node.attrs?.order) || 1;
        const id = ++listCounter, start = order, items = node.content || [];
        const labels = node.type === 'bullet_list' ? ['•'] : items.map((_, index) => `${start + index}.`);
        const markerMm = listMarkerWidthMm(labels, options), itemIndent = base + markerMm;
        for (const item of items) {
          let first = true;
          for (const child of item.content || []) {
            if (child.type === 'paragraph') { visit([child],depth,{marker:first ? (node.type === 'bullet_list' ? '•' : `${order}.`) : '',id,type:node.type,start,markerMm,level},itemIndent,nextBases); first=false; }
            else visit([child],depth+1,null,itemIndent,nextBases);
          }
          order++;
        }
      } else visit(node.content, depth, list, indent, bases);
    }
  };
  visit(document?.content);
  // ProseMirror positions use UTF-16 offsets and count block boundaries.
  let index=0;
  const size=node=>node.type==='text'?node.text.length:node.type==='hard_break'?1:2+(node.content||[]).reduce((sum,child)=>sum+size(child),0);
  const locate=(nodes,start)=>{let position=start;for(const node of nodes||[]){if(node.type==='paragraph'){Object.assign(blocks[index++],{from:position,to:position+size(node),textFrom:position+1});}else locate(node.content,position+1);position+=size(node);}};
  locate(document?.content,0);
  return blocks;
}

export function bodyDocumentText(document) {
  let output = '';
  let previousList = false;
  bodyBlocks(document).forEach((block,index) => {
    if (index) output += block.list && previousList ? '\n' : '\n\n';
    output += (block.marker ? `${'  '.repeat(block.depth)}${block.marker} ` : '') + block.runs.map(run=>run.text).join('');
    previousList = block.list;
  });
  return output;
}

export function bodyDocumentHtml(document) {
  const render = node => {
    if (node.type === 'text') {
      let html = escapeText(node.text);
      if(node.marks?.some(mark=>mark.type==='em')) html=`<em>${html}</em>`;
      if(node.marks?.some(mark=>mark.type==='strong')) html=`<strong>${html}</strong>`;
      return html;
    }
    if(node.type==='hard_break') return '<br>';
    const html=(node.content||[]).map(render).join('');
    if(node.type==='paragraph') return `<p>${html || '<br>'}</p>`;
    if(node.type==='bullet_list') return `<ul>${html}</ul>`;
    if(node.type==='ordered_list') return `<ol start="${Number(node.attrs?.order)||1}">${html}</ol>`;
    if(node.type==='list_item') return `<li>${html}</li>`;
    return html;
  };
  return render(document);
}

// Zeichen, die im Editor unsichtbar sind (weiches Trennzeichen, Breitenlose
// Leerzeichen und Verbinder, Wortverbinder, Byte-Order-Mark sowie die
// Steuerzeichen für die Schreibrichtung U+200E/F, U+202A–U+202E, U+2066–U+2069),
// werden weder gemessen noch gezeichnet. Andere Leerraumzeichen ohne Glyphe in
// den Briefschriften (Tabulator, Zeilentrenner, Geviert- oder ideografisches
// Leerzeichen …) werden als normales Leerzeichen gedruckt. Der Quelltext behält
// jedes Zeichen, damit die Positionen im Editor gültig bleiben.
//
// Tabulatoren: Ein Tabulator gilt überall als ein einzelnes Leerzeichen – im
// PDF, in der Vorschau (siehe .pagination-tab in pagination.css) und in Word.
// Echte Tabstopps würden in den drei Ausgaben unterschiedlich laufen.
export const INVISIBLE_CHARACTERS = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;
const replacedSpaces=/[^\S \n\u00a0\u202f]/gu;
export function printableText(value) {
  return normalizeLineBreaks(value).replace(INVISIBLE_CHARACTERS,'').replace(replacedSpaces,' ');
}

// Für einzeilig gezeichnete Texte: Zeilenumbrüche werden zu Leerzeichen.
export function printableLine(value) {
  return printableText(value).replaceAll('\n',' ');
}

// Zeichen, die in Fehlermeldungen nicht sichtbar wären, werden als „U+XXXX“ benannt.
export function describeCharacter(character) {
  const text = String(character ?? '');
  if (!/[\p{C}\p{Z}]/u.test(text) || text === ' ') return text;
  return `U+${text.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')}`;
}

export function fontStyleKey(run = {}) {
  return run.bold ? (run.italic ? 'bolditalic' : 'semibold') : run.italic ? 'italic' : 'regular';
}

export function wrapStyledRuns(runs, widthPt, fontSizePt, measure) {
  return wrapStyledRunLines(runs,widthPt,fontSizePt,measure).map(line=>line.runs);
}

export function wrapStyledRunLines(runs, widthPt, fontSizePt, measure) {
  const breakableSpace=text=>/[\s​]/u.test(text)&&!['\n','\u00a0','\u202f'].includes(text);
  const characters=[];
  let offset=0;
  for(const run of runs) for(const text of Array.from(run.text)) {
    // \r\n zählt als ein Umbruch, ein einzelnes \r wie \n; die Quellpositionen bleiben erhalten.
    const value=text==='\r'?'\n':text,previous=characters.at(-1);
    if(value==='\n'&&previous?.raw==='\r'&&text==='\n'){previous.to=offset+1;offset+=1;continue;}
    characters.push({text:value,raw:text,bold:Boolean(run.bold),italic:Boolean(run.italic),from:offset,to:offset+text.length});offset+=text.length;
  }
  const tokens=[];
  for(const char of characters) {
    const whitespace=breakableSpace(char.text);
    const previous=tokens.at(-1);
    if(char.text==='\n') tokens.push([char]);
    else if(previous && previous[0].text!=='\n' && breakableSpace(previous[0].text)===whitespace) previous.push(char);
    else tokens.push([char]);
  }
  const lines=[];
  let current=[],width=0,emptyFrom=0;
  const charWidth=char=>measure(char.text,fontSizePt,char);
  const flush=()=>{
    while(current.length && breakableSpace(current.at(-1).text)) current.pop();
    const line=[];
    for(const char of current) {
      const last=line.at(-1);
      if(last && last.bold===char.bold && last.italic===char.italic) last.text+=char.text;
      else line.push({text:char.text,bold:char.bold,italic:char.italic});
    }
    lines.push({runs:line,sourceFrom:current[0]?.from??emptyFrom,sourceTo:current.at(-1)?.to??emptyFrom});current=[];width=0;
  };
  let endsWithBreak=false;
  for(const token of tokens) {
    endsWithBreak=token[0].text==='\n';
    if(endsWithBreak) {flush();emptyFrom=token[0].to;continue;}
    const tokenWidth=token.reduce((sum,char)=>sum+charWidth(char),0);
    if(current.length && width+tokenWidth>widthPt) flush();
    if(!current.length && breakableSpace(token[0].text)) continue;
    for(const char of token) {
      const next=charWidth(char);
      if(current.length && width+next>widthPt) flush();
      current.push(char);width+=next;
    }
  }
  // Ein Umbruch am Ende ergibt wie in Word eine leere letzte Zeile ('a\n' = 2 Zeilen).
  if(current.length || !lines.length || endsWithBreak) flush();
  return lines;
}

export function wordMatches(text) {
  const excluded=[...String(text).matchAll(/(?:https?:\/\/|www\.)\S+|[\w.+-]+@[^\s]+/gu)].map(match=>[match.index,match.index+match[0].length]);
  return [...String(text).matchAll(/\p{L}[\p{L}\p{M}]*(?:[-’'][\p{L}\p{M}]+)*/gu)].filter(match=>match[0].length>1 && match[0].length<=64 && !excluded.some(([from,to])=>match.index>=from && match.index<to)).map(match=>({word:match[0],from:match.index,to:match.index+match[0].length}));
}

function escapeText(text) {
  return String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
