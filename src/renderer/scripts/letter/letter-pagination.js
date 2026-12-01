import { FORM_LAYOUTS, PAGE_GEOMETRY, mmToPt, ptToMm, splitLines } from './letter-layout.js';
import { bodyBlocks, normalizeTypography, wrapStyledRunLines } from './letter-text.js';

export const PREVIEW_PAGE_GAP_MM=8;
export const previewTop=(pageIndex,topMm)=>pageIndex*(PAGE_GEOMETRY.heightMm+PREVIEW_PAGE_GAP_MM)+topMm;

// One layout for the editable letter and PDF. All coordinates are in millimetres.
export function paginateLetter(state,measure,signatureRect=null) {
  const typography=normalizeTypography(state),size=typography.fontSizePt;
  const lineHeightMm=ptToMm(size*typography.lineHeightFactor),spacing=state.verticalSpacing;
  const prepare=(kind,text,extra={})=>({kind,...extra,lines:wrapStyledRunLines(extra.runs||[{text,bold:kind==='subject'||kind==='attachments-title'}],mmToPt(165-(extra.indentMm||0)),size,measure)});
  // Empty fields retain a writable line in the letter, also in the PDF layout.
  const present=(kind,text,extra={})=>prepare(kind,String(text||''),extra);
  const subject=present('subject',state.subject,{afterMm:spacing.subjectSalutation});
  const salutation=present('salutation',state.salutation,{afterMm:spacing.salutationBody});
  const body=bodyBlocks(state.bodyDocument,{measure,fontSizePt:size}).map((block,index,all)=>prepare('body','',{...block,afterMm:index===all.length-1?spacing.bodyClosing:block.list&&all[index+1]?.list?1.5:4.2}));
  const closing=present('closing',state.closing,{afterMm:spacing.closingSignature});
  const name=present('signature',state.senderName,{afterMm:4.2});
  const signingGap=closing||signatureRect?spacing.closingSignature:0;
  const endingHeight=((closing?.lines.length||0)+(name?.lines.length||0))*lineHeightMm+signingGap;
  const attachments=splitLines(state.attachments);
  const capacity=PAGE_GEOMETRY.bottomMm-PAGE_GEOMETRY.continuationTopMm;
  let tailIndex=body.findLastIndex(block=>block.runs.some(run=>run.text.trim()));
  const tailAfter=tailIndex<0?0:body.slice(tailIndex).reduce((sum,block,index)=>sum+(index?block.lines.length*lineHeightMm:0)+block.afterMm,0);
  const run=(keepTail=false)=>{
    let pageIndex=0,cursor=(FORM_LAYOUTS[state.layoutMode]||FORM_LAYOUTS.formB).dateTopMm+5+spacing.dateSubject;
    const commands=[],blocks=[];
    const newPage=()=>{pageIndex++;cursor=PAGE_GEOMETRY.continuationTopMm;};
    const ensure=height=>{if(cursor+height>PAGE_GEOMETRY.bottomMm+0.00001)newPage();};
    const write=(block,keepNext=0)=>{
      if(!block)return;
      const placed={...block,lines:[]};blocks.push(placed);
      const firstKeep=Math.min(block.lines.length,2)*lineHeightMm+keepNext;
      ensure(firstKeep<=capacity?firstKeep:lineHeightMm);
      block.lines.forEach((line,index)=>{
        const remaining=block.lines.length-index;
        // Keep the last two body lines with the closing when a fresh page is needed.
        const tail=keepTail&&block===body[tailIndex]&&remaining<=Math.min(2,block.lines.length)?tailAfter+endingHeight:0;
        const needed=tail?remaining*lineHeightMm+tail:remaining===2?2*lineHeightMm:lineHeightMm;
        ensure(needed<=capacity?needed:lineHeightMm);
        let xMm=25+(block.indentMm||0);
        const runs=line.runs.map(segment=>{const result={...segment,xMm};xMm+=ptToMm(measure(segment.text,size,segment));return result;});
        const command={...line,runs,pageIndex,kind:block.kind,text:line.runs.map(run=>run.text).join(''),marker:index===0?block.marker||'':'',markerMm:block.markerMm||0,indentMm:block.indentMm||0,fontSizePt:size,topMm:cursor,bottomMm:cursor+lineHeightMm};
        placed.lines.push(command);commands.push(command);cursor+=lineHeightMm;
      });
      cursor+=block.afterMm||0;
    };
    write(subject,lineHeightMm);write(salutation);
    body.forEach(block=>write(block));
    const lastBody=commands.findLast(command=>command.kind==='body'&&command.text.trim());
    let compactedMm=0;
    if(endingHeight<=capacity&&cursor+endingHeight>PAGE_GEOMETRY.bottomMm){
      const overflow=cursor+endingHeight-PAGE_GEOMETRY.bottomMm;
      const available=Math.min(2,Math.max(0,spacing.bodyClosing-4));
      if(body.length&&overflow<=available+0.00001){compactedMm=Math.min(available,overflow);cursor-=compactedMm;}
      else ensure(endingHeight);
    }
    const endingPage=pageIndex;
    write(closing);
    if(!closing&&signatureRect){ensure(signingGap+lineHeightMm);cursor+=signingGap;}
    const signature=signatureRect?{...signatureRect,pageIndex,topMm:cursor+signatureRect.offsetTopMm}:null;
    write(name);
    if(attachments.length){cursor+=8;write(prepare('attachments-title','Anlagen',{afterMm:2.5}),lineHeightMm+2.5);attachments.forEach(text=>write(prepare('attachment',text,{afterMm:2.5})));}
    return {commands,blocks,signature,pageCount:pageIndex+1,lineHeightMm,compactedMm,endingPage,lastBodyPage:lastBody?.pageIndex};
  };
  const normal=run();
  if(tailIndex>=0&&normal.endingPage>normal.lastBodyPage&&Math.min(2,body[tailIndex].lines.length)*lineHeightMm+tailAfter+endingHeight<=capacity)return run(true);
  return normal;
}
