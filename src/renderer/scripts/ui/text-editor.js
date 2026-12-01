import { Schema, EditorState, Selection, TextSelection, Plugin, PluginKey, EditorView, Decoration, DecorationSet, baseKeymap, toggleMark, keymap, wrapInList, splitListItem, liftListItem, sinkListItem } from '../../vendor/prosemirror.js';
import { normalizeBodyDocument, bodyDocumentFromText, bodyDocumentText, wordMatches, MAX_LIST_DEPTH } from '../letter/letter-text.js';
import { previewTop } from '../letter/letter-pagination.js';

const schema=new Schema({
  nodes:{
    doc:{content:'block+'},
    paragraph:{content:'inline*',group:'block',parseDOM:[{tag:'p'},{tag:'div'}],toDOM:()=>['p',0]},
    text:{group:'inline'},
    hard_break:{inline:true,group:'inline',selectable:false,parseDOM:[{tag:'br'}],toDOM:()=>['br']},
    bullet_list:{content:'list_item+',group:'block',parseDOM:[{tag:'ul'}],toDOM:()=>['ul',0]},
    ordered_list:{content:'list_item+',group:'block',attrs:{order:{default:1}},parseDOM:[{tag:'ol',getAttrs:dom=>({order:Number(dom.getAttribute('start'))||1})}],toDOM:node=>['ol',{start:node.attrs.order},0]},
    list_item:{content:'paragraph block*',parseDOM:[{tag:'li'}],toDOM:()=>['li',0]},
  },
  marks:{
    strong:{parseDOM:[{tag:'strong'},{tag:'b'},{style:'font-weight',getAttrs:value=>/^(bold|[6-9]\d\d)$/.test(value)?null:false}],toDOM:()=>['strong',0]},
    em:{parseDOM:[{tag:'em'},{tag:'i'},{style:'font-style=italic'}],toDOM:()=>['em',0]},
  },
});
export { schema as editorSchema };

const isList=node=>node.type===schema.nodes.bullet_list||node.type===schema.nodes.ordered_list;
const nestedListLevels=node=>{let deepest=0;node.forEach(child=>{deepest=Math.max(deepest,(isList(child)?1:0)+nestedListLevels(child));});return deepest;};

// Tab rückt Listenpunkte nur bis zur letzten druckbaren Ebene ein. Darüber
// hinaus bleibt der Fokus im Editor (true) und das Dokument unverändert.
export function sinkListItemWithinLimit(itemType=schema.nodes.list_item,maxDepth=MAX_LIST_DEPTH) {
  const sink=sinkListItem(itemType);
  return (state,dispatch)=>{
    const {$from,$to}=state.selection;
    const range=$from.blockRange($to,node=>node.childCount>0&&node.firstChild.type===itemType);
    if(!range)return sink(state,dispatch);
    let levels=0;
    for(let depth=range.depth;depth>0;depth--)if(isList($from.node(depth)))levels++;
    let below=0;
    for(let index=range.startIndex;index<range.endIndex;index++)below=Math.max(below,nestedListLevels(range.parent.child(index)));
    if(levels+1+below>maxDepth)return true;
    return sink(state,dispatch);
  };
}

const spellingKey=new PluginKey('studio-spelling');
const paginationKey=new PluginKey('studio-pagination');

export function createTextEditors({preview,toolbar,onChange,onWordClick,onSpacing,getSettings=()=>({}),restoreSettings=()=>{}}) {
  const views=[];
  const undos=[],redos=[];
  let lastTyping=0,lastEnd=-1;
  let activeView;
  let inlineContext=null;
  const decorationPlugin=new Plugin({key:spellingKey,state:{
    init:()=>DecorationSet.empty,
    apply:(transaction,previous)=>transaction.getMeta(spellingKey) || previous.map(transaction.mapping,transaction.doc),
  },props:{decorations:state=>spellingKey.getState(state)}});
  const plugins=[
    decorationPlugin,
    new Plugin({key:paginationKey,state:{init:()=>DecorationSet.empty,apply:(tr,previous)=>tr.getMeta(paginationKey)||previous.map(tr.mapping,tr.doc)},props:{decorations:state=>paginationKey.getState(state)}}),
    keymap({
      'Mod-b':toggleMark(schema.marks.strong),'Mod-i':toggleMark(schema.marks.em),
      'Mod-z':()=>travel(undos,redos),'Shift-Mod-z':()=>travel(redos,undos),'Mod-y':()=>travel(redos,undos),
      Enter:splitListItem(schema.nodes.list_item),Tab:sinkListItemWithinLimit(),'Shift-Tab':liftListItem(schema.nodes.list_item),
      'Shift-Enter':(state,dispatch)=>{dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());return true;},
      'Mod-Shift-Space':(state,dispatch)=>{dispatch?.(state.tr.insertText('\u00a0').scrollIntoView());return true;},
      'Mod-Enter':()=>{onSpacing(4.2);return true;},'Shift-Mod-Enter':()=>{onSpacing(-4.2);return true;},
    }),keymap(baseKeymap),
  ];
  const createState=(doc,selection)=>EditorState.create({schema,doc,selection,plugins});
  const snapshot=view=>({doc:view.state.doc,selection:view.state.selection.toJSON(),settings:structuredClone(getSettings())});
  function remember() {undos.push(snapshot(activeView));if(undos.length>100)undos.shift();redos.length=0;lastTyping=0;}
  function travel(from,to) {
    if(!from.length)return true;
    to.push(snapshot(activeView));const entry=from.pop();lastTyping=0;
    restoreSettings(entry.settings);
    for(const view of views)view.updateState(createState(entry.doc,view===activeView?Selection.fromJSON(entry.doc,entry.selection):undefined));
    onChange(entry.doc.toJSON(),bodyDocumentText(entry.doc.toJSON()));refreshButtons();activeView.focus();return true;
  }
  function update(view,transaction) {
    if(transaction.docChanged) {
      activeView=view;
      const step=transaction.steps[0],typing=transaction.steps.length===1&&step.toJSON().stepType==='replace'&&!transaction.getMeta('uiEvent');
      const combined=typing&&Date.now()-lastTyping<500&&Math.abs((step.from??-100)-lastEnd)<=1;
      if(!combined)remember();else redos.length=0;
      lastTyping=typing?Date.now():0;lastEnd=step.from+(step.slice?.size||0);
    }
    view.updateState(view.state.apply(transaction));
    if(transaction.docChanged) {
      for(const other of views)if(other!==view){const mirror=other.state.tr;for(const step of transaction.steps)mirror.step(step);other.updateState(other.state.apply(mirror));}
      const document=view.state.doc.toJSON();onChange(document,bodyDocumentText(document));
    }
    refreshButtons();
  }
  function syncCaret(view) {
    // Chromium can deliver selectionchange after the next keydown. Use the
    // visible caret before applying commands, especially after Ctrl+End.
    const selection=view.dom.ownerDocument.getSelection();
    if(!selection?.isCollapsed || !view.dom.contains(selection.focusNode))return;
    const position=view.posAtDOM(selection.focusNode,selection.focusOffset);
    if(!view.state.selection.empty || view.state.selection.head!==position)view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(position))));
  }
  function inList(type,state=activeView.state) {for(let depth=state.selection.$from.depth;depth>0;depth--) if(state.selection.$from.node(depth).type===type)return depth;return 0;}
  function listCommand(type) {
    const state=activeView.state,dispatch=transaction=>update(activeView,transaction);
    const own=inList(type),other=inList(type===schema.nodes.bullet_list?schema.nodes.ordered_list:schema.nodes.bullet_list);
    if(own) return liftListItem(schema.nodes.list_item)(state,dispatch);
    if(other) {dispatch(state.tr.setNodeMarkup(state.selection.$from.before(other),type).scrollIntoView());return true;}
    return wrapInList(type)(state,dispatch);
  }
  function refreshButtons() {
    const state=activeView?.state;if(!state)return;
    const inlineField=document.activeElement?.closest('[data-inline-field]:not([data-inline-field="recipient"])');
    if(inlineField)inlineContext=inlineField;
    else if(views.some(view=>view.dom.contains(document.activeElement)))inlineContext=null;
    const hint=document.getElementById('formattingContextHint');if(hint)hint.hidden=!inlineContext;
    for(const button of toolbar.querySelectorAll('[data-text-command]')) {
      const command=button.dataset.textCommand;
      if(['bold','italic','bullet','number'].includes(command)) {
        const marks=state.storedMarks || state.selection.$from.marks();
        const selected=command==='bold'?marks.some(mark=>mark.type===schema.marks.strong):command==='italic'?marks.some(mark=>mark.type===schema.marks.em):Boolean(inList(command==='bullet'?schema.nodes.bullet_list:schema.nodes.ordered_list));
        button.setAttribute('aria-pressed',String(selected));
        button.disabled=Boolean(inlineContext);
      }
      if(command==='undo')button.disabled=inlineField?!document.queryCommandEnabled('undo'):!undos.length;
      if(command==='redo')button.disabled=inlineField?!document.queryCommandEnabled('redo'):!redos.length;
    }
  }
  for(const [element,label,id] of [[preview,'Brieftext schreiben','bodyEditorField']]) {
    element.removeAttribute('contenteditable');element.removeAttribute('role');element.removeAttribute('aria-multiline');
    element.replaceChildren();
    const view=new EditorView(element,{
      state:createState(schema.nodeFromJSON(bodyDocumentFromText(''))),dispatchTransaction:transaction=>update(view,transaction),
      handleKeyDown:view=>{syncCaret(view);return false;},
      handleScrollToSelection(view){
        const area=view.dom.closest('.preview-area');if(!area)return false;
        const bounds=area.getBoundingClientRect(),tools=area.querySelector('.preview-tools').getBoundingClientRect(),caret=view.coordsAtPos(view.state.selection.head);
        const top=Math.max(bounds.top,tools.bottom)+16,bottom=bounds.bottom-24;
        if(caret.top<top)area.scrollTop+=caret.top-top;
        else if(caret.bottom>bottom)area.scrollTop+=caret.bottom-bottom;
        if(caret.left<bounds.left+20)area.scrollLeft+=caret.left-bounds.left-20;
        else if(caret.right>bounds.right-20)area.scrollLeft+=caret.right-bounds.right+20;
        return true;
      },
      attributes:state=>({id,role:'textbox','aria-label':label,'aria-multiline':'true',lang:'de',spellcheck:'false','data-empty':String(!state.doc.textContent.length)}),
      handleDOMEvents:{focus:()=>{activeView=view;refreshButtons();return false;},beforeinput:(_view,event)=>{if(event.inputType==='historyUndo'||event.inputType==='historyRedo'){event.preventDefault();travel(event.inputType==='historyUndo'?undos:redos,event.inputType==='historyUndo'?redos:undos);return true;}return false;}},
      handleClick:(_view,_position,event)=>{
        const mark=event.target.closest('[data-spelling-from]');
        if(mark){onWordClick(Number(mark.dataset.spellingFrom));return true;}return false;
      },
      transformPastedHTML:html=>html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi,''),
    });
    views.push(view);
  }
  activeView=views[0];
  toolbar.querySelectorAll('[data-text-command]').forEach(button=>{
    button.addEventListener('mousedown',event=>event.preventDefault());
    button.addEventListener('click',()=>{
      syncCaret(activeView);
      const command=button.dataset.textCommand;
      if(document.activeElement?.closest('[data-inline-field]')&&['undo','redo'].includes(command)){document.execCommand(command);refreshButtons();return;}
      const state=activeView.state,dispatch=transaction=>update(activeView,transaction);
      if(command==='bold')toggleMark(schema.marks.strong)(state,dispatch);
      else if(command==='italic')toggleMark(schema.marks.em)(state,dispatch);
      else if(command==='bullet')listCommand(schema.nodes.bullet_list);
      else if(command==='number')listCommand(schema.nodes.ordered_list);
      else if(command==='undo')travel(undos,redos);
      else if(command==='redo')travel(redos,undos);
      activeView.focus();refreshButtons();
    });
  });
  document.addEventListener('focusin',refreshButtons);
  document.addEventListener('input',event=>{if(event.target.closest?.('[data-inline-field]'))refreshButtons();});
  refreshButtons();
  return {
    getDocument:()=>views[0].state.doc.toJSON(),
    resetHistory(){undos.length=0;redos.length=0;lastTyping=0;refreshButtons();},
    rememberSettings(){remember();refreshButtons();},
    undoFromMenu(){if(!views.some(view=>view.dom.contains(document.activeElement)))return false;travel(undos,redos);return true;},
    redoFromMenu(){if(!views.some(view=>view.dom.contains(document.activeElement)))return false;travel(redos,undos);return true;},
    setDocument(value,plainText) {
      const next=schema.nodeFromJSON(normalizeBodyDocument(value,plainText));
      if(next.eq(views[0].state.doc))return;
      undos.length=0;redos.length=0;lastTyping=0;
      views.forEach(view=>view.updateState(createState(next)));refreshButtons();
    },
    setPagination(plan,expectedDocument) {
      const view=views[0],state=view.state;
      if(!state.doc.eq(schema.nodeFromJSON(expectedDocument)))return false;
      const blocks=plan.blocks.filter(block=>block.kind==='body');
      if(!blocks.length)return false;
      const origin=previewTop(blocks[0].lines[0].pageIndex,blocks[0].lines[0].topMm),decorations=[];
      for(const block of blocks){
        const first=block.lines[0],last=block.lines.at(-1),start=previewTop(first.pageIndex,first.topMm),end=previewTop(last.pageIndex,last.bottomMm);
        decorations.push(Decoration.node(block.from,block.to,{class:'paginated-paragraph',style:`top:${start-origin}mm;left:${block.indentMm||0}mm;width:${165-(block.indentMm||0)}mm;height:${end-start}mm;--marker-width:${block.markerMm||7}mm;`,'data-marker':block.marker||''}));
        // Eine leere letzte Zeile nach einem Umbruch bekommt wie im PDF ihren Platz.
        const visible=block.lines.filter((line,index,all)=>line.runs.length||(index>0&&index===all.length-1));
        const text=block.runs.map(run=>run.text).join('');
        let previous=null;
        for(const line of visible){
          const top=previewTop(line.pageIndex,line.topMm);
          const omittedFrom=previous?.sourceTo||0;
          if(line.sourceFrom>omittedFrom)decorations.push(Decoration.inline(block.textFrom+omittedFrom,block.textFrom+line.sourceFrom,{class:'pagination-omitted'}));
          const gap=previous?top-previewTop(previous.pageIndex,previous.topMm)-plan.lineHeightMm:top-start;
          if(previous||gap>0.0001)decorations.push(Decoration.widget(block.textFrom+line.sourceFrom,()=>{
            const spacer=document.createElement('span');spacer.className='pagination-line-break';spacer.style.height=`${Math.max(0,gap)}mm`;spacer.contentEditable='false';spacer.setAttribute('aria-hidden','true');return spacer;
          },{side:-1,ignoreSelection:true,key:`${block.from}-${line.sourceFrom}-${top}`}));
          // Ein Tabulator wird wie im PDF als ein Leerzeichen gezeigt.
          for(let offset=text.indexOf('\t',line.sourceFrom);offset>=0&&offset<line.sourceTo;offset=text.indexOf('\t',offset+1))decorations.push(Decoration.inline(block.textFrom+offset,block.textFrom+offset+1,{class:'pagination-tab'}));
          previous=line;
        }
      }
      view.dom.classList.add('paginated-editor');
      view.dom.style.height=`${previewTop(blocks.at(-1).lines.at(-1).pageIndex,blocks.at(-1).lines.at(-1).bottomMm)-origin}mm`;
      view.updateState(state.apply(state.tr.setMeta(paginationKey,DecorationSet.create(state.doc,decorations))));
      return true;
    },
    clearPagination(){
      for(const view of views){view.dom.classList.remove('paginated-editor');view.dom.style.removeProperty('height');view.updateState(view.state.apply(view.state.tr.setMeta(paginationKey,DecorationSet.empty)));}
    },
    words() {
      const words=[];
      views[0].state.doc.descendants((node,position)=>{
        if(node.type!==schema.nodes.paragraph)return;
        let text='';const positions=[];
        node.descendants((child,relative)=>{
          if(child.isText)for(let index=0;index<child.text.length;index++){text+=child.text[index];positions.push(position+1+relative+index);}
          else if(child.type===schema.nodes.hard_break){text+='\n';positions.push(position+1+relative);}
        });
        for(const match of wordMatches(text)) words.push({...match,from:positions[match.from],to:positions[match.to-1]+1});
        return false;
      });
      return words;
    },
    highlight(issues) {
      for(const view of views){const state=view.state;const decorations=issues.filter(issue=>issue.from>=0 && issue.to<=state.doc.content.size).map(issue=>Decoration.inline(issue.from,issue.to,{class:'spelling-underline','data-spelling-from':String(issue.from),title:'Möglicher Rechtschreibfehler – anklicken'}));view.updateState(state.apply(state.tr.setMeta(spellingKey,DecorationSet.create(state.doc,decorations))));}
    },
    replaceWord(issue,replacement) {
      const state=activeView.state;
      if(state.doc.textBetween(issue.from,issue.to)!==issue.word)return false;
      update(activeView,state.tr.insertText(replacement,issue.from,issue.to).scrollIntoView());return true;
    },
    focus(){views[0].focus();views[0].dispatch(views[0].state.tr.scrollIntoView());},
    setEditable(value){for(const view of views)view.setProps({editable:()=>value});},
  };
}
