export const TEXT_FONTS = Object.freeze({
  sans: { label: 'Source Sans 3', family: 'Source Sans 3', file: 'source-sans-3' },
  serif: { label: 'Source Serif 4', family: 'Source Serif 4', file: 'source-serif-4' },
});
export const TEXT_SIZES = Object.freeze([11, 12, 13, 14, 16]);

export function normalizeTypography(state = {}) {
  const font = Object.hasOwn(TEXT_FONTS, state.bodyFont) ? state.bodyFont : 'sans';
  const size = Number(state.bodyFontSize);
  return { font, fontSizePt: TEXT_SIZES.includes(size) ? size : 11, lineHeightFactor:font==='serif'?1.45:1.35, ...TEXT_FONTS[font] };
}

export function bodyDocumentFromText(value) {
  const paragraphs = String(value ?? '').replaceAll('\r\n', '\n').split(/\n[ \t]*\n/);
  return { type: 'doc', content: paragraphs.map(paragraph => ({
    type: 'paragraph', content: paragraph.split('\n').flatMap((text, index) => [
      ...(index ? [{ type: 'hard_break' }] : []), ...(text ? [{ type: 'text', text }] : []),
    ]),
  })) };
}

export function normalizeBodyDocument(value, plainText) {
  let count = 0;
  const clean = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || ++count > 20000 || depth > 12) throw new Error('Invalid document');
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
    if (plainText !== undefined && bodyDocumentText(document) !== String(plainText).replaceAll('\r\n','\n')) throw new Error('Stale formatting');
    return document;
  } catch { return bodyDocumentFromText(plainText ?? ''); }
}

export function bodyBlocks(document) {
  const blocks = [];
  let listCounter = 0;
  const runs = paragraph => (paragraph.content || []).map(node => node.type === 'hard_break' ? { text:'\n' } : {
    text:node.text || '', bold:Boolean(node.marks?.some(mark => mark.type === 'strong')), italic:Boolean(node.marks?.some(mark => mark.type === 'em')),
  });
  const visit = (nodes, depth = 0, list = null) => {
    for (const node of nodes || []) {
      if (node.type === 'paragraph') blocks.push({ runs:runs(node), marker:list?.marker || '', indentMm:list ? Math.min(35, 7*(depth+1)) : 0, list:Boolean(list), listId:list?.id, listType:list?.type, listStart:list?.start, depth });
      else if (node.type === 'bullet_list' || node.type === 'ordered_list') {
        let order = Number(node.attrs?.order) || 1;
        const id = ++listCounter, start = order;
        for (const item of node.content || []) {
          let first = true;
          for (const child of item.content || []) {
            if (child.type === 'paragraph') { visit([child],depth,{marker:first ? (node.type === 'bullet_list' ? '•' : `${order}.`) : '',id,type:node.type,start}); first=false; }
            else visit([child],depth+1);
          }
          order++;
        }
      } else visit(node.content, depth, list);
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

// Characters that are invisible in the editor (soft hyphen, zero-width space,
// word joiner, byte order mark) are neither measured nor drawn. Other spaces
// without a glyph in the letter fonts (tab, line separator, em or ideographic
// space ...) print as a normal space. The source text keeps every character, so
// offsets used by the editor stay valid.
const invisibleCharacters=/[­​⁠﻿]/gu;
const replacedSpaces=/[^\S \n\r  ﻿]/gu;
export function printableText(value) {
  return String(value ?? '').replace(invisibleCharacters,'').replace(replacedSpaces,' ');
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
  for(const run of runs) for(const text of Array.from(run.text)) {characters.push({text,bold:Boolean(run.bold),italic:Boolean(run.italic),from:offset,to:offset+text.length});offset+=text.length;}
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
  for(const token of tokens) {
    if(token[0].text==='\n') {flush();emptyFrom=token[0].to;continue;}
    const tokenWidth=token.reduce((sum,char)=>sum+charWidth(char),0);
    if(current.length && width+tokenWidth>widthPt) flush();
    if(!current.length && breakableSpace(token[0].text)) continue;
    for(const char of token) {
      const next=charWidth(char);
      if(current.length && width+next>widthPt) flush();
      current.push(char);width+=next;
    }
  }
  if(current.length || !lines.length) flush();
  return lines;
}

export function wordMatches(text) {
  const excluded=[...String(text).matchAll(/(?:https?:\/\/|www\.)\S+|[\w.+-]+@[^\s]+/gu)].map(match=>[match.index,match.index+match[0].length]);
  return [...String(text).matchAll(/\p{L}[\p{L}\p{M}]*(?:[-’'][\p{L}\p{M}]+)*/gu)].filter(match=>match[0].length>1 && match[0].length<=64 && !excluded.some(([from,to])=>match.index>=from && match.index<to)).map(match=>({word:match[0],from:match.index,to:match.index+match[0].length}));
}

function escapeText(text) {
  return String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
