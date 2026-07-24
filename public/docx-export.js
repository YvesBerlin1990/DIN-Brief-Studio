import {
  FORM_LAYOUTS,
  defaultMeasureTextPt,
  fitAddressBlock,
  fitSingleLine,
  isValidIsoDate,
  wrapText,
} from "./letter-layout.js";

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
  marginTopMm: 20,
  marginRightMm: 20,
  marginBottomMm: 20,
  marginLeftMm: 25,
};

export function createDocxBlob(letterState) {
  return new Blob([createDocxPackage(letterState)], { type: docxMimeType });
}

export function createDocxPackage(letterState) {
  const files = {
    "[Content_Types].xml": contentTypesXml(),
    "_rels/.rels": relationshipsXml(),
    "word/document.xml": documentXml(letterState),
    "word/styles.xml": stylesXml(),
    "word/settings.xml": settingsXml(),
  };
  return createZip(files);
}

export function documentXml(letterState) {
  const state = normalizeState(letterState);
  const layout = FORM_LAYOUTS[state.layoutMode] || FORM_LAYOUTS.formB;
  const informationBlockData = hasInformationBlockData(state);
  const bodyParts = [
    printerMarksXml(state),
    senderFrameXml(state, layout),
    recipientFrameXml(state, layout),
    informationBlockData ? infoBlockFrameXml(state, layout) : "",
    dateFrameXml(state, layout),
    spacerParagraph(layout.dateTopMm + 5 + state.verticalSpacing.dateSubject - page.marginTopMm),
    subjectParagraph(state.subject, state.verticalSpacing),
    standardParagraph(state.salutation, { afterMm: state.verticalSpacing.salutationBody }),
    ...bodyParagraphs(state.bodyText, state.verticalSpacing),
    standardParagraph(state.closing, { afterMm: state.verticalSpacing.closingSignature }),
    standardParagraph(state.senderName, { afterMm: 4.2 }),
    ...attachmentParagraphs(state.attachments),
    sectionPropertiesXml(),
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
    closing: stringValue("closing"),
    verticalSpacing: normalizeVerticalSpacing(source.verticalSpacing, source.layoutMode === "formA" ? "formA" : "formB"),
  };
}

function senderFrameXml(state, layout) {
  const text = state.senderWindowLine || [state.senderName, state.senderStreet, state.senderCity].filter(Boolean).join(" · ");
  const heightMm = layout.senderHeightMm || 12.7;
  const fit = fitSingleLine(text, {
    widthMm: 85,
    maxPt: 8,
    minPt: 6,
    measure: defaultMeasureTextPt,
  });
  if (!fit.fits) {
    throw new Error("Die Absenderzeile ist zu lang. Bitte kürzen oder auf wesentliche Angaben beschränken.");
  }
  return framedParagraph({
    frame: {
      xMm: 20,
      yMm: layout.senderTopMm,
      widthMm: 85,
      heightMm,
    },
    runs: textRuns(text, { sizePt: fit.fontSizePt, color: "777777", underline: true }),
    lineSpacingDxa: mmToDxa(heightMm),
  });
}

function recipientFrameXml(state, layout) {
  const fit = fitAddressBlock(state.recipient, {
    widthMm: layout.addressWidthMm,
    heightMm: layout.addressHeightMm,
    maxPt: 11,
    minPt: 8,
    measure: defaultMeasureTextPt,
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

function dateFrameXml(state, layout) {
  const text = standardDateLine(state);
  if (!text) return "";
  const fit = fitSingleLine(text, { widthMm: 65, maxPt: 11, minPt: 9, measure: defaultMeasureTextPt });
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

function infoBlockFrameXml(state, layout) {
  const sourceLines = [
    ...senderPlainLines(state),
    ...informationBlockRows(state).map(([label, value]) => `${label}  ${value}`),
  ];
  const maxHeightMm = Math.max(18, layout.dateTopMm - layout.infoTopMm - 2);
  let fontSizePt = 8;
  let lineHeightMm = 3.45;
  let lines = sourceLines.flatMap((line) => wrapText(line, 65, fontSizePt, { measure: defaultMeasureTextPt }));
  if (lines.length * lineHeightMm > maxHeightMm) {
    fontSizePt = 7;
    lineHeightMm = 3;
    lines = sourceLines.flatMap((line) => wrapText(line, 65, fontSizePt, { measure: defaultMeasureTextPt }));
  }
  if (lines.length * lineHeightMm > maxHeightMm) {
    throw new Error("Der Informationsblock enthält zu viele oder zu lange Angaben.");
  }

  return framedParagraph({
    frame: {
      xMm: 125,
      yMm: layout.infoTopMm,
      widthMm: 65,
      heightMm: maxHeightMm,
    },
    runs: textRuns(lines.join("\n"), { sizePt: fontSizePt, color: "202327" }),
    align: "right",
    lineSpacingDxa: mmToDxa(lineHeightMm),
  });
}

function printerMarksXml(state) {
  const lines = [];
  if (state.showMarks) {
    lines.push(markFrameXml(105, 5, false), markFrameXml(210, 5, false));
  }
  if (state.showPunch) {
    lines.push(markFrameXml(148.5, 10, true));
  }
  return lines.join("");
}

function markFrameXml(topMm, widthMm, dashed) {
  return paragraphXml({
    frame: { xMm: -25, yMm: topMm - 0.4, widthMm, heightMm: 0.4 },
    runs: [runXml(" ", { sizePt: 1, color: "FFFFFF" })],
    spacing: { beforeDxa: 0, afterDxa: 0, lineDxa: 1, lineRule: "exact" },
    border: { style: dashed ? "dashed" : "single", color: "B0B0B0", size: 2 },
  });
}

function spacerParagraph(heightMm) {
  return paragraphXml({
    runs: [runXml(" ", { sizePt: 1, color: "FFFFFF" })],
    spacing: {
      beforeDxa: 0,
      afterDxa: 0,
      lineDxa: mmToDxa(Math.max(0, heightMm)),
      lineRule: "exact",
    },
  });
}

function subjectParagraph(text, verticalSpacing) {
  return paragraphXml({
    runs: textRuns(text, { sizePt: 11, bold: true, color: "000000" }),
    spacing: { beforeDxa: 0, afterDxa: mmToDxa(verticalSpacing.subjectSalutation), lineDxa: 324, lineRule: "auto" },
  });
}

function standardParagraph(text, options = {}) {
  if (!text) return "";
  return paragraphXml({
    runs: textRuns(text, { sizePt: options.sizePt || 11, color: options.color || "000000" }),
    spacing: {
      beforeDxa: mmToDxa(options.beforeMm || 0),
      afterDxa: mmToDxa(options.afterMm ?? 4.2),
      lineDxa: options.lineDxa || 324,
      lineRule: "auto",
    },
  });
}

function bodyParagraphs(text, verticalSpacing) {
  const paragraphs = splitParagraphs(text);
  return paragraphs.map((paragraph, index) =>
    standardParagraph(paragraph, { afterMm: index === paragraphs.length - 1 ? verticalSpacing.bodyClosing : 4.2 }),
  );
}

function attachmentParagraphs(attachments) {
  const lines = splitLines(attachments);
  if (!lines.length) return [];

  return [
    paragraphXml({
      runs: textRuns("Anlagen", { sizePt: 11, bold: true, color: "000000" }),
      spacing: { beforeDxa: mmToDxa(8), afterDxa: mmToDxa(4.2), lineDxa: 317, lineRule: "auto" },
    }),
    ...lines.map((line) => standardParagraph(line, { afterMm: 4.2, lineDxa: 317 })),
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

function paragraphXml({ runs, spacing, frame, align, tabs, border }) {
  const pPr = [
    frame ? frameXml(frame) : "",
    tabsXml(tabs),
    align ? `<w:jc w:val="${align}"/>` : "",
    border ? `<w:pBdr><w:bottom w:val="${border.style}" w:sz="${border.size}" w:space="0" w:color="${border.color}"/></w:pBdr>` : "",
    spacingXml(spacing),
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
  return `<w:tabs>${tabs.map((tab) => `<w:tab w:val="left" w:pos="${tab.positionDxa}"/>`).join("")}</w:tabs>`;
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
  const lines = String(text || "").split("\n");
  return lines.flatMap((line, index) => [index > 0 ? breakXml() : "", runXml(line, options)]).filter(Boolean);
}

function runXml(text, options = {}) {
  const rPr = [
    `<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>`,
    options.bold ? "<w:b/>" : "",
    options.underline ? '<w:u w:val="single"/>' : "",
    `<w:color w:val="${options.color || "000000"}"/>`,
    `<w:sz w:val="${Math.round((options.sizePt || 11) * 2)}"/>`,
  ]
    .filter(Boolean)
    .join("");

  return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function breakXml() {
  return "<w:r><w:br/></w:r>";
}

function tabXml() {
  return "<w:r><w:tab/></w:r>";
}

function sectionPropertiesXml() {
  return `<w:sectPr>
      <w:pgSz w:w="${page.widthDxa}" w:h="${page.heightDxa}"/>
      <w:pgMar w:top="${mmToDxa(page.marginTopMm)}" w:right="${mmToDxa(page.marginRightMm)}" w:bottom="${mmToDxa(page.marginBottomMm)}" w:left="${mmToDxa(page.marginLeftMm)}" w:header="0" w:footer="0" w:gutter="0"/>
    </w:sectPr>`;
}

function normalizeVerticalSpacing(value, layoutMode) {
  const source = value && typeof value === "object" ? value : {};
  const fallback = standardVerticalSpacing(layoutMode);
  return Object.fromEntries(
    spacingKeys.map((key) => {
      const [min, max] = spacingLimits[key];
      const parsed = Number.parseFloat(String(source[key] ?? fallback[key]).replace(",", "."));
      const nextValue = Number.isFinite(parsed) ? parsed : fallback[key];
      return [key, roundMm(Math.min(max, Math.max(min, nextValue)))];
    }),
  );
}

function standardVerticalSpacing(layoutMode) {
  const layout = FORM_LAYOUTS[layoutMode] || FORM_LAYOUTS.formB;
  return {
    dateSubject: roundMm(layout.contentTopMm - layout.dateTopMm - 5),
    subjectSalutation: 8,
    salutationBody: 4.2,
    bodyClosing: 11.2,
    closingSignature: 22,
  };
}

function roundMm(value) {
  return Math.round(value * 100) / 100;
}

function contentTypesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
</Types>`;
}

function relationshipsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
}

function stylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:color w:val="000000"/></w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr><w:spacing w:after="${ptToDxa(0)}" w:line="324" w:lineRule="auto"/></w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="0" w:line="324" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:color w:val="000000"/></w:rPr>
  </w:style>
</w:styles>`;
}

function settingsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:displayBackgroundShape/>
  <w:defaultTabStop w:val="708"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;
}

function hasReferenceData(state) {
  return [state.customerId, state.contractId, state.theirReference, state.ourReference].some((value) =>
    String(value || "").trim(),
  );
}

function hasInformationBlockData(state) {
  return [state.senderStreet, state.senderCity, state.senderContact].some((value) => String(value || "").trim())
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
  return [state.senderStreet, state.senderCity, state.senderContact].filter(Boolean);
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
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function splitParagraphs(value) {
  return String(value || "")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

function mmToDxa(value) {
  return Math.round(value * dxaPerMm);
}

function ptToDxa(value) {
  return Math.round(value * dxaPerPt);
}

function escapeXml(value) {
  return String(value || "")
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
    const data = encoder.encode(content);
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
