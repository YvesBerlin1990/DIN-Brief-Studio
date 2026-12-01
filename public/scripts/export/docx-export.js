import { normalizeAddressFields, effectiveSenderLine, senderInformationLines, letterInformationRows } from '../letter/address-tools.js';
import {
  FORM_LAYOUTS,
  normalizeVerticalSpacing,
  standardVerticalSpacing,
  defaultMeasureTextPt,
  PAGE_GEOMETRY,
  fitAddressBlock,
  fitSingleLine,
  fitInformationBlock,
  isValidIsoDate,
  wrapText,
} from "../letter/letter-layout.js";
import { normalizeTypography, normalizeBodyDocument, bodyBlocks, TEXT_FONTS, printableText, normalizeLineBreaks, INVISIBLE_CHARACTERS } from "../letter/letter-text.js";
import { loadTextFontBytes } from "../letter/text-fonts.js";
import { normalizeDocumentExtras, letterheadLayout, signatureLayout, sniffAssetType } from "../library/document-assets.js";

const docxMimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const dxaPerMm = 56.6929133858;
const dxaPerPt = 20;

const spacingKeys = ["dateSubject", "subjectSalutation", "salutationBody", "bodyClosing", "closingSignature"];
const spacingLimits = {
  dateSubject: [2, 36],
  subjectSalutation: [2, 30],
  salutationBody: [2, 24],
  bodyClosing: [4, 42],
  closingSignature: [8, 60],
};

const page = {
  widthMm: 210,
  heightMm: 297,
  widthDxa: 11906,
  heightDxa: 16838,
  // Continuation pages start at the same height as in the PDF and preview.
  marginTopMm: PAGE_GEOMETRY.continuationTopMm,
  marginRightMm: 20,
  marginBottomMm: 20,
  marginLeftMm: 25,
};

export async function createDocxBlob(letterState, options = {}) {
  const typography = normalizeTypography(letterState);
  const fonts = { sans: await loadTextFontBytes("sans") };
  if (typography.font !== "sans") fonts[typography.font] = await loadTextFontBytes(typography.font);
  const extras=normalizeDocumentExtras(letterState),images={};
  for(const ref of [extras.letterhead.enabled?extras.letterhead.logo:null,extras.signatureImage].filter(Boolean)){
    if(options.imageResolver)images[ref.id]=await options.imageResolver(ref);
    else if(options.assetResolver)images[ref.id]={bytes:await options.assetResolver(ref),type:ref.type,width:ref.width,height:ref.height};
    else throw new Error(`Das Bild „${ref.name}“ ist für die Word-Ausgabe nicht verfügbar.`);
  }
  const measure = await createFontMeasure(fonts.sans, options.fontkit);
  // Die Breite der Listennummern wird mit der Briefschrift gemessen, wie im PDF.
  const bodyMeasure = typography.font === "sans" ? measure : await createFontMeasure(fonts[typography.font], options.fontkit);
  return new Blob([createDocxPackage(letterState, { fonts, images, measure, bodyMeasure })], { type: docxMimeType });
}

// Measures text with the real metrics of the embedded sans font, exactly like
// pdf-lib does for the PDF (sum of advance widths, no optional ligatures), so
// both exports accept and fit the same sender, address and date lines.
export async function createFontMeasure(fontBytes, fontkit) {
  try {
    if (!fontBytes?.regular) return defaultMeasureTextPt;
    return createFontMeasureSync(fontkit || await resolveFontkit(), fontBytes);
  } catch {
    return defaultMeasureTextPt;
  }
}

async function resolveFontkit() {
  if (globalThis.fontkit) return globalThis.fontkit;
  if (typeof document !== "undefined") {
    // The UMD bundle registers itself as globalThis.fontkit when imported.
    try { await import(new URL("../../vendor/fontkit-1.1.1.umd.min.js", import.meta.url).href); } catch {}
    if (globalThis.fontkit) return globalThis.fontkit;
  }
  const module = await import("@pdf-lib/fontkit");
  return module.default || module;
}

export function createFontMeasureSync(fontkit, fontBytes) {
  const features = { liga: false, clig: false, dlig: false, hlig: false };
  const faces = { regular: fontkit.create(new Uint8Array(fontBytes.regular)) };
  faces.semibold = fontBytes.semibold ? fontkit.create(new Uint8Array(fontBytes.semibold)) : faces.regular;
  const cache = new Map();
  return (text, sizePt, bold = false) => {
    const face = bold ? faces.semibold : faces.regular;
    const value = printableText(text);
    const key = `${bold ? 1 : 0}:${value}`;
    if (!cache.has(key)) {
      const glyphs = value ? face.layout(value, { ...features }).glyphs : [];
      cache.set(key, glyphs.reduce((sum, glyph) => sum + glyph.advanceWidth, 0) / face.unitsPerEm);
    }
    return cache.get(key) * sizePt;
  };
}

export function createDocxPackage(letterState, options = {}) {
  const typography = normalizeTypography(letterState);
  const state=normalizeState(letterState);
  const refs=[state.letterhead.enabled?state.letterhead.logo:null,state.signatureImage].filter(Boolean);
  const images=Object.fromEntries(refs.map(ref=>[ref.id,options.images?.[ref.id]]));
  for(const ref of refs)if(!images[ref.id]?.bytes || !['image/png','image/jpeg'].includes(images[ref.id].type) || sniffAssetType(new Uint8Array(images[ref.id].bytes))!==images[ref.id].type)throw new Error(`Das Bild „${ref.name}“ ist für die Word-Ausgabe nicht verfügbar.`);
  const files = {
    "[Content_Types].xml": contentTypesXml(state),
    "_rels/.rels": relationshipsXml(),
    "word/document.xml": documentXml(letterState, {images, measure: options.measure, bodyMeasure: options.bodyMeasure}),
    "word/styles.xml": stylesXml(typography),
    "word/settings.xml": settingsXml(),
    "word/numbering.xml": numberingXml(letterState),
    "word/_rels/document.xml.rels": documentRelationshipsXml(state,images),
  };
  if(state.letterhead.enabled){
    files['word/header1.xml']=letterheadHeaderXml(state,images,options.measure);
    files['word/_rels/header1.xml.rels']=imageRelationshipsXml(images);
  }
  files['word/footer1.xml']=footerXml(state);
  for(const ref of refs)files[`word/media/${ref.id}.${images[ref.id].type==='image/png'?'png':'jpg'}`]=images[ref.id].bytes;
  addEmbeddedFonts(files, options.fonts || {}, typography.font);
  return createZip(files);
}

export function documentXml(letterState, options = {}) {
  const state = normalizeState(letterState);
  const layout = FORM_LAYOUTS[state.layoutMode] || FORM_LAYOUTS.formB;
  const informationBlockData = hasInformationBlockData(state);
  const typography = normalizeTypography(state);
  const measure = options.measure || defaultMeasureTextPt;
  const bodyMeasure = options.bodyMeasure || (typography.font === "sans" ? measure : defaultMeasureTextPt);
  const bodyParts = [
    printerMarksXml(state),
    senderFrameXml(state, layout, measure),
    recipientFrameXml(state, layout, measure),
    informationBlockData ? infoBlockFrameXml(state, layout, measure) : "",
    dateFrameXml(state, layout, measure),
    spacerParagraph(layout.dateTopMm + 5 + state.verticalSpacing.dateSubject - page.marginTopMm),
    subjectParagraph(state.subject, state.verticalSpacing, typography),
    standardParagraph(state.salutation, { afterMm: state.verticalSpacing.salutationBody, keepEmpty: true, ...typography }),
    ...bodyParagraphs(state, typography, bodyMeasure),
    standardParagraph(state.closing, { afterMm: state.verticalSpacing.closingSignature, keepNext: true, keepEmpty: true, ...typography }),
    signatureParagraph(state,typography,options.images||{}),
    ...attachmentParagraphs(state.attachments, typography),
    sectionPropertiesXml(state),
  ];

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.filter(Boolean).join("\n    ")}
  </w:body>
</w:document>`;
}

function normalizeState(letterState) {
  const source = letterState && typeof letterState === "object" ? letterState : {};
  const stringValue = (key) => (source[key] == null ? "" : String(source[key]));
  return {
    ...normalizeDocumentExtras(source),
    layoutMode: source.layoutMode === "formA" ? "formA" : "formB",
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
    verticalSpacing: normalizeVerticalSpacing(source.verticalSpacing, source.layoutMode === "formA" ? "formA" : "formB"),
  };
}

function senderFrameXml(state, layout, measure) {
  const text = effectiveSenderLine(state);
  const heightMm = layout.senderHeightMm || 12.7;
  const fit = fitSingleLine(text, {
    widthMm: layout.senderWidthMm,
    maxPt: 8,
    minPt: 8,
    measure,
  });
  if (!fit.fits) {
    throw new Error("Die Absenderzeile ist zu lang. Bitte kürzen oder auf wesentliche Angaben beschränken.");
  }
  return framedParagraph({
    frame: {
      xMm: layout.senderLeftMm,
      yMm: layout.senderTopMm,
      widthMm: layout.senderWidthMm,
      heightMm,
    },
    runs: textRuns(text, { sizePt: fit.fontSizePt, color: "202327" }),
    lineSpacingDxa: mmToDxa(heightMm),
  });
}

function recipientFrameXml(state, layout, measure) {
  const fit = fitAddressBlock(state.recipient, {
    widthMm: layout.addressWidthMm,
    heightMm: layout.addressHeightMm,
    maxPt: 11,
    minPt: 8,
    measure,
  });
  if (state.recipient && !fit.fits) {
    throw new Error("Die Empfängeranschrift passt nicht sicher in das Anschriftfeld.");
  }
  return framedParagraph({
    frame: {
      xMm: layout.addressLeftMm || 20,
      yMm: layout.addressTopMm,
      widthMm: layout.addressWidthMm || 85,
      heightMm: layout.addressHeightMm || 45,
    },
    runs: textRuns(fit.lines.join("\n"), { sizePt: fit.fontSizePt, color: "000000" }),
    lineSpacingDxa: mmToDxa(fit.lineHeightMm),
  });
}

function dateFrameXml(state, layout, measure) {
  const text = standardDateLine(state);
  if (!text) return "";
  const fit = fitSingleLine(text, { widthMm: 65, maxPt: 11, minPt: 9, measure });
  if (!fit.fits) {
    throw new Error("Die Orts- und Datumszeile ist zu lang.");
  }
  return framedParagraph({
    frame: {
      xMm: 125,
      yMm: layout.dateTopMm,
      widthMm: 65,
      heightMm: 5,
    },
    align: "right",
    runs: textRuns(text, { sizePt: fit.fontSizePt, color: "000000" }),
  });
}

function infoBlockFrameXml(state, layout, measure) {
  const fit=fitInformationBlock(letterInformationRows(state),state.layoutMode,measure);
  if(!fit.fits)throw new Error('Kontakt- oder Bezugsangaben sind zu lang. Bitte kürzen, damit sie gut lesbar bleiben.');
  const {fontSizePt,lineHeightMm,lines}=fit,maxHeightMm=fit.heightMm;
  return framedParagraph({
    frame: {
      xMm: 125,
      yMm: layout.infoTopMm,
      widthMm: 65,
      heightMm: maxHeightMm,
    },
    runs: textRuns(lines.map(line=>line.text).join("\n"), { sizePt: fontSizePt, color: "202327" }),
    align: "right",
    lineSpacingDxa: mmToDxa(lineHeightMm),
  });
}

function printerMarksXml(state) {
  const lines = [];
  if (state.showMarks) {
    const layout = FORM_LAYOUTS[state.layoutMode] || FORM_LAYOUTS.formB;
    for (const topMm of layout.foldMarksMm) lines.push(markFrameXml(topMm, 5, false));
  }
  if (state.showPunch) {
    lines.push(markFrameXml(148.5, 10, true));
  }
  return lines.join("");
}

function markFrameXml(topMm, widthMm, dashed) {
  return paragraphXml({
    frame: { xMm: 0, yMm: topMm - 0.4, widthMm, heightMm: 0.4 },
    runs: [runXml(" ", { sizePt: 1, color: "FFFFFF" })],
    spacing: { beforeDxa: 0, afterDxa: 0, lineDxa: 1, lineRule: "exact" },
    border: { style: dashed ? "dashed" : "single", color: "B0B0B0", size: 2 },
  });
}

function spacerParagraph(heightMm,keepNext=false) {
  return paragraphXml({
    keepNext,
    runs: [runXml(" ", { sizePt: 1, color: "FFFFFF" })],
    spacing: {
      beforeDxa: 0,
      afterDxa: 0,
      lineDxa: mmToDxa(Math.max(0, heightMm)),
      lineRule: "exact",
    },
  });
}

function subjectParagraph(text, verticalSpacing, typography) {
  return paragraphXml({
    runs: textRuns(text, { sizePt: typography.fontSizePt, font: typography.family, bold: true, color: "000000" }),
    keepNext: true,
    spacing: { beforeDxa: 0, afterDxa: mmToDxa(verticalSpacing.subjectSalutation), lineDxa: ptToDxa(typography.fontSizePt*typography.lineHeightFactor), lineRule: "exact" },
  });
}

function standardParagraph(text, options = {}) {
  // An empty salutation keeps its line in the pagination, so keep it here too.
  if (!text && !options.keepEmpty) return "";
  return paragraphXml({
    runs: textRuns(text, { sizePt: options.fontSizePt || options.sizePt || 11, font:options.family, color: options.color || "000000" }),
    keepNext: options.keepNext,
    spacing: {
      beforeDxa: mmToDxa(options.beforeMm || 0),
      afterDxa: mmToDxa(options.afterMm ?? 4.2),
      lineDxa: ptToDxa((options.fontSizePt || options.sizePt || 11)*(options.lineHeightFactor || 1.35)),
      lineRule: "exact",
    },
  });
}

function bodyParagraphs(state, typography, measure = defaultMeasureTextPt) {
  // Einzug und hängender Einzug entsprechen der Markerspalte von PDF und Vorschau.
  const paragraphs = bodyBlocks(state.bodyDocument, { fontSizePt: typography.fontSizePt, measure: (text, size) => measure(text, size, false) });
  return paragraphs.map((paragraph, index) => paragraphXml({
    runs: paragraph.runs.flatMap(run => textRuns(run.text, { ...run, sizePt:typography.fontSizePt, font:typography.family })),
    numbering: paragraph.marker ? { id:paragraph.listId, level:paragraph.level } : null,
    tabs: paragraph.marker ? [{ val:"num", positionDxa:mmToDxa(paragraph.indentMm) }] : null,
    indent: paragraph.list ? { left:paragraph.indentMm, hanging:paragraph.marker ? paragraph.markerMm : 0 } : null,
    spacing: { beforeDxa:0, afterDxa:mmToDxa(index===paragraphs.length-1 ? state.verticalSpacing.bodyClosing : paragraph.list && paragraphs[index+1]?.list ? 1.5 : 4.2), lineDxa:ptToDxa(typography.fontSizePt*typography.lineHeightFactor), lineRule:"exact" },
  }));
}

function attachmentParagraphs(attachments, typography) {
  const lines = splitLines(attachments);
  if (!lines.length) return [];

  return [
    paragraphXml({
      runs: textRuns("Anlagen", { sizePt: typography.fontSizePt, font:typography.family, bold: true, color: "000000" }),
      spacing: { beforeDxa: mmToDxa(12.2), afterDxa: mmToDxa(2.5), lineDxa: ptToDxa(typography.fontSizePt*typography.lineHeightFactor), lineRule: "exact" },
    }),
    ...lines.map((line) => standardParagraph(line, { afterMm: 2.5, ...typography })),
  ];
}

function framedParagraph({ frame, runs, align, tabs, lineSpacingDxa, lineSpacingAuto }) {
  return paragraphXml({
    runs,
    align,
    tabs,
    frame,
    spacing: {
      beforeDxa: 0,
      afterDxa: 0,
      lineDxa: lineSpacingDxa || lineSpacingAuto || 276,
      lineRule: lineSpacingDxa ? "exact" : "auto",
    },
  });
}

function paragraphXml({ runs, spacing, frame, align, tabs, border, keepNext, numbering, indent }) {
  const pPr = [
    keepNext ? '<w:keepNext/>' : '',
    frame ? frameXml(frame) : "",
    numbering ? `<w:numPr><w:ilvl w:val="${numbering.level}"/><w:numId w:val="${numbering.id}"/></w:numPr>` : '',
    border ? `<w:pBdr><w:bottom w:val="${border.style}" w:sz="${border.size}" w:space="0" w:color="${border.color}"/></w:pBdr>` : "",
    tabsXml(tabs),
    spacingXml(spacing),
    indent ? `<w:ind w:left="${mmToDxa(indent.left)}" w:hanging="${mmToDxa(indent.hanging)}"/>` : '',
    align ? `<w:jc w:val="${align}"/>` : "",
  ]
    .filter(Boolean)
    .join("");

  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${runs.join("")}</w:p>`;
}

function frameXml(frame) {
  return `<w:framePr w:w="${mmToDxa(frame.widthMm)}" w:h="${mmToDxa(frame.heightMm)}" w:hRule="exact" w:x="${mmToDxa(frame.xMm)}" w:y="${mmToDxa(frame.yMm)}" w:hAnchor="page" w:vAnchor="page" w:wrap="none"/>`;
}

function tabsXml(tabs) {
  if (!tabs?.length) return "";
  return `<w:tabs>${tabs.map((tab) => `<w:tab w:val="${tab.val || "left"}" w:pos="${tab.positionDxa}"/>`).join("")}</w:tabs>`;
}

function spacingXml(spacing) {
  if (!spacing) return "";
  const parts = [];
  if (Number.isFinite(spacing.beforeDxa)) parts.push(`w:before="${Math.max(0, Math.round(spacing.beforeDxa))}"`);
  if (Number.isFinite(spacing.afterDxa)) parts.push(`w:after="${Math.max(0, Math.round(spacing.afterDxa))}"`);
  if (Number.isFinite(spacing.lineDxa)) parts.push(`w:line="${Math.max(1, Math.round(spacing.lineDxa))}"`);
  if (spacing.lineRule) parts.push(`w:lineRule="${spacing.lineRule}"`);
  return parts.length ? `<w:spacing ${parts.join(" ")}/>` : "";
}

function textRuns(text, options = {}) {
  const lines = normalizeLineBreaks(text || "").split("\n");
  return lines.flatMap((line, index) => [index > 0 ? breakXml() : "", runXml(line, options)]).filter(Boolean);
}

function runPropertiesXml(options = {}) {
  const rPr = [
    `<w:rFonts w:ascii="${escapeXml(options.font || 'Source Sans 3')}" w:hAnsi="${escapeXml(options.font || 'Source Sans 3')}"/>`,
    options.bold ? "<w:b/>" : "",
    options.italic ? "<w:i/>" : "",
    options.underline ? '<w:u w:val="single"/>' : "",
    `<w:color w:val="${options.color || "000000"}"/>`,
    `<w:sz w:val="${Math.round((options.sizePt || 11) * 2)}"/>`,
    '<w:lang w:val="de-DE"/>',
  ]
    .filter(Boolean)
    .join("");
  return `<w:rPr>${rPr}</w:rPr>`;
}

function runXml(text, options = {}) {
  // Ein Tabulator wird wie im PDF und in der Vorschau ein Leerzeichen.
  // Weiche Trennzeichen werden Words bedingte Trennstriche; die übrigen
  // unsichtbaren Format- und Richtungszeichen entfallen wie im PDF.
  const parts = wordText(text).split(/(\u00ad)/u).map((part) =>
    part === "\u00ad" ? "<w:softHyphen/>" : part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : "",
  );
  return `<w:r>${runPropertiesXml(options)}${parts.join("") || '<w:t xml:space="preserve"></w:t>'}</w:r>`;
}

// Wie printableText, aber weiche Trennzeichen und breitenlose Leerzeichen
// (Umbruchstellen) bleiben für Word erhalten.
function wordText(value) {
  return normalizeLineBreaks(value).replace(INVISIBLE_CHARACTERS, (character) => (character === "\u00ad" || character === "\u200b" ? character : "")).replace(/[\t\r\n]/g, " ");
}

function breakXml() {
  return "<w:r><w:br/></w:r>";
}

function tabXml() {
  return "<w:r><w:tab/></w:r>";
}

function sectionPropertiesXml(state) {
  return `<w:sectPr>
      ${state.letterhead.enabled?'<w:headerReference w:type="first" r:id="rId-header" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>':''}
      <w:footerReference w:type="default" r:id="rId-footer" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><w:footerReference w:type="first" r:id="rId-footer" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>
      <w:pgSz w:w="${page.widthDxa}" w:h="${page.heightDxa}"/>
      <w:pgMar w:top="${mmToDxa(page.marginTopMm)}" w:right="${mmToDxa(page.marginRightMm)}" w:bottom="${mmToDxa(page.marginBottomMm)}" w:left="${mmToDxa(page.marginLeftMm)}" w:header="0" w:footer="${mmToDxa(state.letterhead.enabled&&state.letterhead.footer?3:9)}" w:gutter="0"/>
      ${state.letterhead.enabled?'<w:titlePg/>':''}
    </w:sectPr>`;
}



function roundMm(value) {
  return Math.round(value * 100) / 100;
}

function contentTypesXml(state) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>
  <Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>
  ${state.letterhead.enabled?'<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>':''}
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`;
}

function relationshipsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
}

function stylesXml(typography) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr><w:rFonts w:ascii="${typography.family}" w:hAnsi="${typography.family}"/><w:sz w:val="${typography.fontSizePt*2}"/><w:color w:val="000000"/><w:lang w:val="de-DE"/></w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr><w:spacing w:after="${ptToDxa(0)}" w:line="${ptToDxa(typography.fontSizePt*typography.lineHeightFactor)}" w:lineRule="exact"/></w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="0" w:line="${ptToDxa(typography.fontSizePt*typography.lineHeightFactor)}" w:lineRule="exact"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${typography.family}" w:hAnsi="${typography.family}"/><w:sz w:val="${typography.fontSizePt*2}"/><w:color w:val="000000"/><w:lang w:val="de-DE"/></w:rPr>
  </w:style>
</w:styles>`;
}

function settingsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:displayBackgroundShape/>
  <w:embedTrueTypeFonts/>
  <w:defaultTabStop w:val="708"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;
}

function documentRelationshipsXml(state,images) {
  const base='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${['styles','settings','fontTable','numbering'].map(name=>`<Relationship Id="rId-${name}" Type="${base}${name}" Target="${name}.xml"/>`).join('')}${state.letterhead.enabled?`<Relationship Id="rId-header" Type="${base}header" Target="header1.xml"/>`:''}<Relationship Id="rId-footer" Type="${base}footer" Target="footer1.xml"/>${imageRelationships(images)}</Relationships>`;
}

function numberingXml(state) {
  const blocks=bodyBlocks(normalizeBodyDocument(state?.bodyDocument,state?.bodyText || ''));
  const lists=[...new Map(blocks.filter(block=>block.list).map(block=>[block.listId,block])).values()];
  const definitions=['bullet','decimal'].map((type,id)=>`<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="multilevel"/>${Array.from({length:9},(_,level)=>`<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${type}"/><w:lvlText w:val="${type==='bullet'?'•':`%${level+1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${mmToDxa(7*(level+1))}" w:hanging="${mmToDxa(7)}"/></w:pPr></w:lvl>`).join('')}</w:abstractNum>`).join('');
  const instances=lists.map(list=>`<w:num w:numId="${list.listId}"><w:abstractNumId w:val="${list.listType==='bullet_list'?0:1}"/><w:lvlOverride w:ilvl="${list.level}"><w:startOverride w:val="${list.listStart||1}"/></w:lvlOverride></w:num>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${definitions}${instances}</w:numbering>`;
}

function addEmbeddedFonts(files, fonts, selected) {
  const entries=[],relations=[];
  let index=0;
  for(const key of new Set(['sans',selected])) {
    const embeds=[];
    for(const [style,tag] of [['regular','embedRegular'],['semibold','embedBold'],['italic','embedItalic'],['bolditalic','embedBoldItalic']]) {
      const bytes=fonts[key]?.[style];if(!bytes)continue;
      const id=`font${++index}`,fontKey=crypto.randomUUID().toUpperCase();
      const mask=fontKey.replaceAll('-','').match(/../g).map(value=>parseInt(value,16)).reverse();
      const data=new Uint8Array(bytes);
      for(let offset=0;offset<Math.min(32,data.length);offset++)data[offset]^=mask[offset%16];
      files[`word/fonts/${id}.odttf`]=data;
      embeds.push(`<w:${tag} r:id="${id}" w:fontKey="{${fontKey}}"/>`);
      relations.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/${id}.odttf"/>`);
    }
    entries.push(`<w:font w:name="${TEXT_FONTS[key].family}"><w:family w:val="${key==='sans'?'swiss':'roman'}"/><w:pitch w:val="variable"/>${embeds.join('')}</w:font>`);
  }
  files['word/fontTable.xml']=`<?xml version="1.0" encoding="UTF-8"?><w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${entries.join('')}</w:fonts>`;
  if(relations.length)files['word/_rels/fontTable.xml.rels']=`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relations.join('')}</Relationships>`;
}

function hasReferenceData(state) {
  return [state.customerId, state.contractId, state.theirReference, state.ourReference].some((value) =>
    String(value || "").trim(),
  );
}

function hasInformationBlockData(state) {
  return senderInformationLines(state).length > 0
    || hasReferenceData(state);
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

function formatDate(value) {
  if (!value) return "";
  return new Date(`${value}T12:00:00`).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function splitLines(value) {
  return String(value || "")
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function splitParagraphs(value) {
  return String(value || "")
    .split(/(?:\r\n?|\n){2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

function mmToDxa(value) {
  return Math.round(value * dxaPerMm);
}

function ptToDxa(value) {
  return Math.round(value * dxaPerPt);
}

// Characters XML 1.0 forbids (control characters, U+FFFE, U+FFFF) would make
// Word reject the whole file, so they are dropped.
const illegalXmlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu;

function escapeXml(value) {
  return String(value ?? "")
    .replace(illegalXmlCharacters, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function createZip(files) {
  const encoder = new TextEncoder();
  const fileRecords = [];
  const centralRecords = [];
  let offset = 0;

  Object.entries(files).forEach(([name, content]) => {
    const nameBytes = encoder.encode(name);
    const data = typeof content === "string" ? encoder.encode(content) : new Uint8Array(content);
    const crc = crc32(data);
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const local = new DataView(localHeader.buffer);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, 0, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);
    fileRecords.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const central = new DataView(centralHeader.buffer);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, 0, true);
    central.setUint16(14, 0, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralRecords.push(centralHeader);
    offset += localHeader.length + data.length;
  });

  const centralSize = centralRecords.reduce((sum, record) => sum + record.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, Object.keys(files).length, true);
  endView.setUint16(10, Object.keys(files).length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...fileRecords, ...centralRecords, end]);
}

function crc32(data) {
  let crc = -1;
  for (let index = 0; index < data.length; index += 1) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ data[index]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function imageRelationships(images) {
  return Object.entries(images).map(([id,image])=>`<Relationship Id="rId-img-${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${id}.${image.type==='image/png'?'png':'jpg'}"/>`).join('');
}
function imageRelationshipsXml(images) { return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${imageRelationships(images)}</Relationships>`; }
function letterheadHeaderXml(state,images,measure=defaultMeasureTextPt) {
  const logo=state.letterhead.logo,layout=letterheadLayout(state.letterhead,state.layoutMode,measure,logo?images[logo.id]:null);
  const parts=layout.rows.map(row=>framedParagraph({frame:{xMm:25,yMm:row.topMm,widthMm:165-(layout.logo?layout.logo.widthMm+8:0),heightMm:row.fontSizePt*25.4/72+1},runs:textRuns(row.text,{font:'Source Sans 3',sizePt:row.fontSizePt,bold:row.bold,color:'293143'}),lineSpacingDxa:ptToDxa(row.fontSizePt*1.1)}));
  if(logo)parts.push(paragraphXml({runs:[imageAnchorXml(logo.id,layout.logo,11,'Logo','page')],spacing:{beforeDxa:0,afterDxa:0,lineDxa:1,lineRule:'exact'}}));
  return `<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${parts.join('')||'<w:p/>'}</w:hdr>`;
}
function footerXml(state) {
  const lines=state.letterhead.enabled&&state.letterhead.footer?state.letterhead.footer.split(/\r\n?|\n/):[];
  const footer=lines.map(text=>paragraphXml({runs:textRuns(text,{font:'Source Sans 3',sizePt:9,color:'4D5766'}),spacing:{beforeDxa:0,afterDxa:0,lineDxa:mmToDxa(3.6),lineRule:'exact'}}));
  return `<?xml version="1.0" encoding="UTF-8"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${footer.join('')}${pageNumberParagraph()}</w:ftr>`;
}
// Like the PDF, show "Seite x von y" only when the letter has several pages.
function pageNumberParagraph() {
  const style={font:'Source Sans 3',sizePt:8,color:'6B737A'};
  const rPr=runPropertiesXml(style);
  const field=(type)=>`<w:r>${rPr}<w:fldChar w:fldCharType="${type}"/></w:r>`;
  const instruction=text=>`<w:r>${rPr}<w:instrText xml:space="preserve">${escapeXml(text)}</w:instrText></w:r>`;
  const simple=(code,cached)=>[field('begin'),instruction(` ${code} `),field('separate'),runXml(cached,style),field('end')].join('');
  const runs=[field('begin'),instruction(' IF '),simple('NUMPAGES','1'),instruction(' > 1 "Seite '),simple('PAGE','1'),instruction(' von '),simple('NUMPAGES','1'),instruction('" "" '),field('separate'),field('end')];
  return paragraphXml({runs,align:'right',spacing:{beforeDxa:0,afterDxa:0,lineDxa:mmToDxa(3.2),lineRule:'exact'}});
}
function signatureParagraph(state,typography,images) {
  if(!state.signatureImage)return standardParagraph(state.senderName,{afterMm:4.2,keepEmpty:true,...typography});
  const ref=state.signatureImage,rect=signatureLayout(state,images[ref.id]);
  return paragraphXml({runs:[imageAnchorXml(ref.id,{...rect,xMm:25,topMm:rect.offsetTopMm},12,'Bildunterschrift','paragraph'),...textRuns(state.senderName,{font:typography.family,sizePt:typography.fontSizePt,color:'000000'})],spacing:{beforeDxa:0,afterDxa:mmToDxa(4.2),lineDxa:ptToDxa(typography.fontSizePt*typography.lineHeightFactor),lineRule:'exact'}});
}
function imageAnchorXml(id,rect,number,label,verticalReference) {
  const emu=mm=>Math.round(mm*36000),cx=emu(rect.widthMm),cy=emu(rect.heightMm);
  return `<w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(rect.xMm)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${verticalReference}"><wp:posOffset>${emu(rect.topMm)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${number}" name="${label}" descr="${label}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${number}" name="${label}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId-img-${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}
