import { normalizeAddressFields, effectiveSenderLine, senderInformationLines, letterInformationRows } from '../letter/address-tools.js';
import {
  FORM_LAYOUTS,
  normalizeVerticalSpacing,
  standardVerticalSpacing,
  PAGE_GEOMETRY,
  fitAddressBlock,
  fitSingleLine,
  fitInformationBlock,
  isValidIsoDate,
  mmToPt,
  ptToMm,
  splitLines,
  splitParagraphs,
  wrapText,
} from "../letter/letter-layout.js";
import { normalizeTypography, normalizeBodyDocument, bodyBlocks, fontStyleKey, printableText, printableLine, describeCharacter, LIST_MARKER_MIN_MM } from "../letter/letter-text.js";
import { loadTextFontBytes } from "../letter/text-fonts.js";
import { normalizeDocumentExtras, letterheadLayout, signatureLayout, fitImage, sniffAssetType } from "../library/document-assets.js";

import { paginateLetter } from '../letter/letter-pagination.js';

const pdfMimeType = "application/pdf";
const a4SizePt = [mmToPt(PAGE_GEOMETRY.widthMm), mmToPt(PAGE_GEOMETRY.heightMm)];
const spacingKeys = ["dateSubject", "subjectSalutation", "salutationBody", "bodyClosing", "closingSignature"];
const spacingLimits = {
  dateSubject: [2, 36],
  subjectSalutation: [2, 30],
  salutationBody: [2, 24],
  bodyClosing: [4, 42],
  closingSignature: [8, 60],
};

let browserFontBytesPromise;
let libraryPromise;
const pageFontKeys = new WeakMap();

function embedLetterFont(document, bytes) {
  // Optional ligatures can lack a reliable Unicode mapping in a full font.
  // Keep letters separate for copying, searching and preview measurements.
  // Fontkit mutates the features object, so each font gets its own options.
  return document.embedFont(bytes, {
    subset: false,
    features: { liga: false, clig: false, dlig: false, hlig: false },
  });
}

export class PdfLayoutError extends Error {
  constructor(message, code = "pdf-layout") {
    super(message);
    this.name = "PdfLayoutError";
    this.code = code;
  }
}

export async function createPdfBlob(letterState, options = {}) {
  const bytes = await createPdfDocument(letterState, options);
  return new Blob([bytes], { type: pdfMimeType });
}

export async function createPdfDocument(letterState, options = {}) {
  const artifact = await createPdfArtifact(letterState, options);
  return artifact.bytes;
}

export async function createPdfArtifact(letterState, options = {}) {
  const state = normalizeState(letterState);
  const libraries = await resolveLibraries(options);
  const fontBytes = await resolveFontBytes(options);
  const pdfDocument = await libraries.PDFDocument.create();
  pdfDocument.registerFontkit(libraries.fontkit);
  pdfDocument.setTitle(state.subject || "Brief");
  pdfDocument.setAuthor(state.senderName || "DIN-Brief Studio");
  pdfDocument.setCreator("DIN-Brief Studio");
  pdfDocument.setProducer("DIN-Brief Studio");

  const fonts = {
    regular: await embedLetterFont(pdfDocument, fontBytes.regular),
    semibold: await embedLetterFont(pdfDocument, fontBytes.semibold),
  };
  const typography = normalizeTypography(state);
  const textFontBytes = typography.font === "sans" ? fontBytes : options.textFontBytes || await loadTextFontBytes(typography.font);
  const textFonts = typography.font === "sans" ? { ...fonts } : {
    regular: await embedLetterFont(pdfDocument, textFontBytes.regular),
    semibold: await embedLetterFont(pdfDocument, textFontBytes.semibold),
  };
  const usedStyles = new Set(bodyBlocks(state.bodyDocument).flatMap(block => block.runs.map(fontStyleKey)));
  for (const style of ["italic", "bolditalic"]) if (usedStyles.has(style)||options.layoutOnly) {
    if (!textFontBytes[style]) throw new PdfLayoutError("Die kursive Briefschrift ist nicht verfügbar.", "font-load");
    textFonts[style] = await embedLetterFont(pdfDocument, textFontBytes[style]);
  }
  // Breitenspeicher dieser Messfunktion; die Vorschau behält sie dauerhaft, darum begrenzt.
  const widths=new Map(),widthCacheLimit=5000;
  const measure=(text,size,run)=>{const key=`${fontStyleKey(run)}:${size}:${text}`;if(!widths.has(key)){if(widths.size>=widthCacheLimit)widths.clear();widths.set(key,(textFonts[fontStyleKey(run)]||textFonts.regular).widthOfTextAtSize(printableLine(text),size));}return widths.get(key);};
  measure.cacheSize=()=>widths.size;
  if(options.layoutOnly) {
    const pagination=paginateLetter(state,measure,state.signatureImage?signatureLayout(state):null);
    return {pagination,measure};
  }
  assertSupportedCharacters(state, fonts, textFonts);

  const diagnostics = { pages: [], commands: [], pageCount: 0 };
  const layout = FORM_LAYOUTS[state.layoutMode] || FORM_LAYOUTS.formB;
  const firstPage = addPage(pdfDocument, diagnostics);
  drawFirstPage(firstPage, state, layout, fonts, libraries.rgb, diagnostics);
  const embedImage = async ref => {
    const source = options.imageResolver ? await options.imageResolver(ref) : { bytes: await requiredAsset(ref, options), type: ref.type };
    const image = source.type === "image/png" ? await pdfDocument.embedPng(source.bytes) : await pdfDocument.embedJpg(source.bytes);
    return { image, width:image.width, height:image.height };
  };
  const logo = state.letterhead.enabled && state.letterhead.logo ? await embedImage(state.letterhead.logo) : null;
  const signature = state.signatureImage ? await embedImage(state.signatureImage) : null;
  const heading = state.letterhead.enabled ? letterheadLayout(state.letterhead,state.layoutMode,(text,size,bold)=>(bold?fonts.semibold:fonts.regular).widthOfTextAtSize(printableLine(text),size),logo) : null;
  if (heading) {
    for (const row of heading.rows) drawTextTop(firstPage,row.text,{xMm:25,topMm:row.topMm,font:row.bold?fonts.semibold:fonts.regular,fontSizePt:row.fontSizePt,color:libraries.rgb(0.16,0.19,0.26)});
    if (logo) drawImageTop(firstPage,logo.image,heading.logo);
    diagnostics.commands.push(...heading.rows.map(row=>({kind:"letterhead",pageIndex:0,text:row.text,topMm:row.topMm,bottomMm:row.topMm+row.fontSizePt*25.4/72})));
  }

  const pagination=paginateLetter(state,measure,signature?signatureLayout(state,signature):null);
  while(pdfDocument.getPageCount()<pagination.pageCount)addPage(pdfDocument,diagnostics);
  const pages=pdfDocument.getPages();
  for(const command of pagination.commands){
    const page=pages[command.pageIndex];
    if(command.marker)drawTextTop(page,command.marker,{xMm:25+command.indentMm-(command.markerMm||LIST_MARKER_MIN_MM),topMm:command.topMm,font:textFonts.regular,fontSizePt:command.fontSizePt,color:libraries.rgb(0.125,0.137,0.153)});
    const runs=command.runs.map(run=>{
      const font=textFonts[fontStyleKey(run)]||textFonts.regular;
      return {...run,font:font.name};
    });
    drawStyledLine(page,command,textFonts,libraries);
    diagnostics.commands.push({...command,runs,topMm:roundMm(command.topMm),bottomMm:roundMm(command.bottomMm)});
  }
  if(signature&&pagination.signature){
    const rect=pagination.signature;
    drawImageTop(pages[rect.pageIndex],signature.image,{...rect,xMm:25});
    diagnostics.commands.push({pageIndex:rect.pageIndex,kind:'signature-image',topMm:rect.topMm,bottomMm:rect.topMm+rect.heightMm});
  }

  diagnostics.letterPageCount = pdfDocument.getPageCount();
  if (heading?.footer.length) for (const pdfPage of pdfDocument.getPages()) heading.footer.forEach((text,index)=>drawTextTop(pdfPage,text,{xMm:25,topMm:282+index*3.6,font:fonts.regular,fontSizePt:9,color:libraries.rgb(0.3,0.34,0.4)}));
  drawPageNumbers(pdfDocument, fonts.regular, libraries.rgb, diagnostics.letterPageCount,Boolean(heading?.footer.length));
  if (options.includeAttachments ?? state.includeAttachmentFiles) {
    for (const ref of state.attachmentFiles) {
      if (ref.type === "application/pdf") {
        const source = await libraries.PDFDocument.load(await requiredAsset(ref,options));
        if(source.getPageCount()!==ref.pages)throw new PdfLayoutError(`Die Seitenzahl von „${ref.name}“ stimmt nicht mit der gespeicherten Datei überein.`);
        const form=source.getForm();
        if(form.getFields().length){source.registerFontkit(libraries.fontkit);const formFont=await embedLetterFont(source,fontBytes.regular);form.updateFieldAppearances(formFont);form.flatten({updateFieldAppearances:false});}
        for(const page of await pdfDocument.copyPages(source,source.getPageIndices())){
          pdfDocument.addPage(page);const size=page.getSize();diagnostics.pages.push({index:diagnostics.pages.length,kind:"attachment",assetId:ref.id,widthMm:ptToMm(size.width),heightMm:ptToMm(size.height)});
        }
      } else {
        const image=await embedImage(ref),rect=fitImage(image.width,image.height,170,257);
        const page=addPage(pdfDocument,diagnostics);Object.assign(diagnostics.pages.at(-1),{kind:"attachment",assetId:ref.id});
        drawImageTop(page,image.image,{...rect,xMm:(210-rect.widthMm)/2,topMm:(297-rect.heightMm)/2});
      }
    }
  }
  diagnostics.pageCount = pdfDocument.getPageCount();
  diagnostics.attachmentPageCount = diagnostics.pageCount-diagnostics.letterPageCount;
  const bytes = await pdfDocument.save({ useObjectStreams: true });
  return { bytes, diagnostics, pagination };
}

function drawFirstPage(pdfPage, state, layout, fonts, rgb, diagnostics) {
  const grey = rgb(0.467, 0.467, 0.467);
  const dark = rgb(0.125, 0.137, 0.153);

  if (state.showMarks) drawFoldMarks(pdfPage, rgb, layout);
  if (state.showPunch) drawPunchMark(pdfPage, rgb);

  const senderLine = senderWindowLine(state);
  const senderFit = fitSingleLine(senderLine, {
    widthMm: layout.senderWidthMm,
    maxPt: 8,
    minPt: 8,
    measure: (text, size) => fonts.regular.widthOfTextAtSize(printableLine(text), size),
  });
  if (!senderFit.fits) {
    throw new PdfLayoutError("Die Absenderzeile ist zu lang. Bitte kürzen oder auf wesentliche Angaben beschränken.", "sender-overflow");
  }

  const senderTextTopMm = layout.senderTopMm + Math.max(0, (layout.senderHeightMm - ptToMm(senderFit.fontSizePt * 1.2)) / 2);
  drawTextTop(pdfPage, senderLine, {
    xMm: layout.senderLeftMm,
    topMm: senderTextTopMm,
    font: fonts.regular,
    fontSizePt: senderFit.fontSizePt,
    color: dark,
  });
  if (senderLine) {
    diagnostics.commands.push({kind:"sender",pageIndex:0,text:senderLine,xMm:layout.senderLeftMm,fontSizePt:senderFit.fontSizePt,topMm:roundMm(senderTextTopMm),bottomMm:roundMm(senderTextTopMm+ptToMm(senderFit.fontSizePt*1.2))});
  }

  const addressFit = fitAddressBlock(state.recipient, {
    widthMm: layout.addressWidthMm,
    heightMm: layout.addressHeightMm,
    maxPt: 11,
    minPt: 8,
    measure: (text, size) => fonts.regular.widthOfTextAtSize(printableLine(text), size),
  });
  if (state.recipient && !addressFit.fits) {
    throw new PdfLayoutError(
      "Die Empfängeranschrift passt nicht sicher in das Anschriftfeld. Bitte kürzen oder sinnvoll auf weniger Zeilen verteilen.",
      "recipient-overflow",
    );
  }
  addressFit.lines.forEach((line, index) => {
    const topMm = layout.addressTopMm + index * addressFit.lineHeightMm;
    drawTextTop(pdfPage, line, {
      xMm: layout.addressLeftMm,
      topMm,
      font: fonts.regular,
      fontSizePt: addressFit.fontSizePt,
      color: dark,
    });
    diagnostics.commands.push({
      pageIndex: 0,
      kind: "recipient",
      text: line,
      topMm: roundMm(topMm),
      bottomMm: roundMm(topMm + addressFit.lineHeightMm),
    });
  });

  if (hasInformationBlockData(state)) {
    drawInfoBlock(pdfPage, state, layout, fonts, rgb, diagnostics);
  }

  const dateLine = standardDateLine(state);
  if (dateLine) {
    const dateFit = fitSingleLine(dateLine, {
      widthMm: 65,
      maxPt: 11,
      minPt: 9,
      measure: (text, size) => fonts.regular.widthOfTextAtSize(printableLine(text), size),
    });
    if (!dateFit.fits) {
      throw new PdfLayoutError("Die Orts- und Datumszeile ist zu lang.", "date-overflow");
    }
    drawTextTop(pdfPage, dateLine, {
      xMm: 125 + 65 - dateFit.widthPt / (72 / 25.4),
      topMm: layout.dateTopMm,
      font: fonts.regular,
      fontSizePt: dateFit.fontSizePt,
      color: dark,
    });
  }
}

function drawInfoBlock(pdfPage, state, layout, fonts, rgb, diagnostics) {
  const fit=fitInformationBlock(letterInformationRows(state),state.layoutMode,(text,size)=>fonts.regular.widthOfTextAtSize(printableLine(text),size));
  const {widthMm,fontSizePt,lineHeightMm,lines}=fit;
  if(!fit.fits)throw new PdfLayoutError('Kontakt- oder Bezugsangaben sind zu lang. Bitte kürzen, damit sie gut lesbar bleiben.','info-overflow');

  lines.forEach((line, index) => {
    const textWidthPt = fonts.regular.widthOfTextAtSize(printableLine(line.text), fontSizePt);
    const topMm = layout.infoTopMm + index * lineHeightMm;
    drawTextTop(pdfPage, line.text, {
      xMm: 125 + widthMm - textWidthPt / (72 / 25.4),
      topMm,
      font: fonts.regular,
      fontSizePt,
      color: line.kind === "sender-info" ? rgb(0.302, 0.349, 0.376) : rgb(0.125, 0.137, 0.153),
    });
    diagnostics.commands.push({
      pageIndex: 0,
      kind: line.kind,
      text: line.text,
      topMm: roundMm(topMm),
      bottomMm: roundMm(topMm + lineHeightMm),
    });
  });
}

function drawFoldMarks(pdfPage, rgb, layout) {
  const color = rgb(0.69, 0.69, 0.69);
  for (const topMm of layout.foldMarksMm) drawHorizontalMark(pdfPage, topMm, 5, color, 0.25);
}

function drawPunchMark(pdfPage, rgb) {
  drawHorizontalMark(pdfPage, 148.5, 10, rgb(0.69, 0.69, 0.69), 0.3, [2, 2]);
}

function drawHorizontalMark(pdfPage, topMm, widthMm, color, thickness, dashArray) {
  pdfPage.drawLine({
    start: { x: 0, y: topMmToPdfY(topMm) },
    end: { x: mmToPt(widthMm), y: topMmToPdfY(topMm) },
    thickness,
    color,
    dashArray,
  });
}

function drawPageNumbers(pdfDocument, font, rgb, pageCount, hasFooter = false) {
  if (pageCount <= 1) return;
  pdfDocument.getPages().forEach((pdfPage, index) => {
    const label = `Seite ${index + 1} von ${pageCount}`;
    const size = 8;
    const width = font.widthOfTextAtSize(label, size);
    pdfPage.drawText(label, {
      x: mmToPt(190) - width,
      y: mmToPt(hasFooter ? 4 : 10),
      size,
      font,
      color: rgb(0.42, 0.45, 0.48),
    });
  });
}

function addPage(pdfDocument, diagnostics) {
  const page = pdfDocument.addPage(a4SizePt);
  diagnostics.pages.push({ index: diagnostics.pages.length, widthMm: 210, heightMm: 297 });
  return page;
}

function drawTextTop(pdfPage, value, options) {
  const text = printableLine(value);
  if (!text) return;
  pdfPage.drawText(text, {
    x: mmToPt(options.xMm),
    y: topMmToPdfY(options.topMm) - options.fontSizePt,
    size: options.fontSizePt,
    // Each call draws one positioned run, not a paragraph. Advancing the text
    // cursor here makes some readers insert a newline at a formatting change.
    lineHeight: 0,
    font: options.font,
    color: options.color,
  });
}

function drawStyledLine(page,line,fonts,pdf) {
  if(!line.runs.length)return;
  let keys=pageFontKeys.get(page);
  if(!keys){keys=new Map();pageFontKeys.set(page,keys);}
  const operators=[pdf.pushGraphicsState(),pdf.beginText(),pdf.setFillingColor(pdf.rgb(0.125,0.137,0.153)),pdf.setTextMatrix(1,0,0,1,mmToPt(line.runs[0].xMm),topMmToPdfY(line.topMm)-line.fontSizePt)];
  // A styled word is one text line. Keep its cursor continuous across font
  // changes so PDF readers do not infer extra spaces between its letters.
  for(const run of line.runs){
    const font=fonts[fontStyleKey(run)]||fonts.regular;
    if(!keys.has(font.ref))keys.set(font.ref,page.node.newFontDictionary(font.name,font.ref));
    operators.push(pdf.setFontAndSize(keys.get(font.ref),line.fontSizePt),pdf.showText(font.encodeText(printableLine(run.text))));
  }
  operators.push(pdf.endText(),pdf.popGraphicsState());page.pushOperators(...operators);
}

function drawImageTop(page,image,rect) { page.drawImage(image,{x:mmToPt(rect.xMm),y:mmToPt(297-rect.topMm-rect.heightMm),width:mmToPt(rect.widthMm),height:mmToPt(rect.heightMm)}); }
async function requiredAsset(ref,options) {
  if(!options.assetResolver)throw new PdfLayoutError(`Die Datei „${ref.name}“ ist für die Ausgabe nicht verfügbar.`);
  const bytes=new Uint8Array(await options.assetResolver(ref));
  if(bytes.length!==ref.size || sniffAssetType(bytes)!==ref.type)throw new PdfLayoutError(`Die Datei „${ref.name}“ ist beschädigt.`);
  return bytes;
}

async function resolveLibraries(options) {
  if (options.PDFDocument && options.rgb && options.fontkit) {
    const pdfLib=globalThis.PDFLib||await import('pdf-lib');
    return { ...pdfLib, PDFDocument: options.PDFDocument, rgb: options.rgb, fontkit: options.fontkit };
  }
  if (globalThis.PDFLib?.PDFDocument && globalThis.PDFLib?.rgb && globalThis.fontkit) {
    return { ...globalThis.PDFLib, fontkit: globalThis.fontkit };
  }
  if (!libraryPromise) {
    libraryPromise = Promise.all([import("pdf-lib"), import("@pdf-lib/fontkit")]).then(([pdfLib, fontkitModule]) => ({
      ...pdfLib,
      fontkit: fontkitModule.default || fontkitModule,
    }));
  }
  return libraryPromise;
}

async function resolveFontBytes(options) {
  if (options.fontBytes?.regular && options.fontBytes?.semibold) return options.fontBytes;
  return loadTextFontBytes("sans");
}

async function assertFontResponse(response) {
  if (!response.ok) {
    throw new PdfLayoutError("Die PDF-Schrift konnte nicht geladen werden.", "font-load");
  }
  return new Uint8Array(await response.arrayBuffer());
}

function assertSupportedCharacters(state, fonts, textFonts) {
  const regularSet = new Set(fonts.regular.getCharacterSet());
  const semiboldSet = new Set(fonts.semibold.getCharacterSet());
  const regularTexts = [
    senderWindowLine(state),
    state.recipient,
    ...senderPlainLines(state),
    ...informationBlockRows(state).flat(),
    standardDateLine(state),
  ];
  const boldTexts = [];
  const unsupported = [
    ...unsupportedCharacters(regularTexts.join("\n"), regularSet),
    ...unsupportedCharacters(boldTexts.join("\n"), semiboldSet),
  ];
  for (const [text, style] of [[state.subject, "semibold"], ["Anlagen", "semibold"], [state.salutation, "regular"], [state.closing, "regular"], [state.senderName, "regular"], [state.attachments, "regular"], ...bodyBlocks(state.bodyDocument).flatMap(block => block.runs.map(run => [run.text, fontStyleKey(run)]))]) {
    unsupported.push(...unsupportedCharacters(text, new Set((textFonts[style] || textFonts.regular).getCharacterSet())));
  }
  if(state.letterhead.enabled)for(const [key,style] of [['title','semibold'],['subtitle','regular'],['contact','regular'],['footer','regular']])unsupported.push(...unsupportedCharacters(state.letterhead[key],new Set(fonts[style].getCharacterSet())));
  if (unsupported.length) {
    const shown = [...new Set(unsupported.map(describeCharacter))].slice(0, 8).join(" ");
    throw new PdfLayoutError(
      `Die eingebettete Schrift unterstützt folgende Zeichen nicht: ${shown}. Bitte ersetze diese Zeichen für den PDF-Export.`,
      "unsupported-characters",
    );
  }
}

function unsupportedCharacters(text, characterSet) {
  return Array.from(printableText(text)).filter((character) => {
    const codePoint = character.codePointAt(0);
    return !/[ \n\r]/u.test(character) && !characterSet.has(codePoint);
  });
}

function normalizeState(letterState) {
  const source = letterState && typeof letterState === "object" ? letterState : {};
  const stringValue = (key) => (source[key] == null ? "" : String(source[key]));
  const layoutMode = source.layoutMode === "formA" ? "formA" : "formB";
  return {
    layoutMode,
    ...normalizeDocumentExtras(source),
    showMarks: source.showMarks !== false,
    showPunch: source.showPunch !== false,
    senderName: stringValue("senderName"),
    senderWindowLine: stringValue("senderWindowLine"),
    senderStreet: stringValue("senderStreet"),
    senderCity: stringValue("senderCity"),
    senderContact: stringValue("senderContact"),
    recipient: stringValue("recipient"),
    customerId: stringValue("customerId"),
    contractId: stringValue("contractId"),
    theirReference: stringValue("theirReference"),
    ourReference: stringValue("ourReference"),
    attachments: stringValue("attachments"),
    place: stringValue("place"),
    date: isValidIsoDate(stringValue("date")) ? stringValue("date") : "",
    subject: stringValue("subject"),
    salutation: stringValue("salutation"),
    bodyText: stringValue("bodyText"),
    bodyDocument: normalizeBodyDocument(source.bodyDocument, stringValue("bodyText")),
    bodyFont: normalizeTypography(source).font,
    bodyFontSize: normalizeTypography(source).fontSizePt,
    closing: stringValue("closing"),
    ...normalizeAddressFields(source),
    verticalSpacing: normalizeVerticalSpacing(source.verticalSpacing, layoutMode),
  };
}



function senderWindowLine(state) {
  return effectiveSenderLine(state);
}

function hasInformationBlockData(state) {
  return senderPlainLines(state).length > 0 || informationBlockRows(state).length > 0;
}

function informationBlockRows(state) {
  return [
    ["Kundennummer", state.customerId],
    ["Vertragsnummer", state.contractId],
    ["Ihr Zeichen", state.theirReference],
    ["Unser Zeichen", state.ourReference],
  ].filter(([, value]) => value);
}

function senderPlainLines(state) {
  return senderInformationLines(state);
}

function standardDateLine(state) {
  return [state.place, formatDate(state.date)].filter(Boolean).join(", ");
}

export function formatDate(value) {
  if (!isValidIsoDate(value)) return "";
  const [year, month, day] = value.split("-").map(Number);
  // The date is a calendar day, not an instant: format it in UTC as built.
  return new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function topMmToPdfY(value) {
  return mmToPt(PAGE_GEOMETRY.heightMm - value);
}

function roundMm(value) {
  return Math.round(Number(value) * 100) / 100;
}
