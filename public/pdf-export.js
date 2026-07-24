import {
  FORM_LAYOUTS,
  PAGE_GEOMETRY,
  fitAddressBlock,
  fitSingleLine,
  isValidIsoDate,
  mmToPt,
  ptToMm,
  splitLines,
  splitParagraphs,
  wrapText,
} from "./letter-layout.js";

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
    regular: await pdfDocument.embedFont(fontBytes.regular, { subset: false }),
    semibold: await pdfDocument.embedFont(fontBytes.semibold, { subset: false }),
  };
  assertSupportedCharacters(state, fonts);

  const diagnostics = { pages: [], commands: [], pageCount: 0 };
  const layout = FORM_LAYOUTS[state.layoutMode] || FORM_LAYOUTS.formB;
  const firstPage = addPage(pdfDocument, diagnostics);
  drawFirstPage(firstPage, state, layout, fonts, libraries.rgb, diagnostics);

  const flow = createFlowWriter({
    pdfDocument,
    firstPage,
    fonts,
    color: libraries.rgb(0.125, 0.137, 0.153),
    diagnostics,
    startTopMm: layout.dateTopMm + 5 + state.verticalSpacing.dateSubject,
  });

  flow.writeParagraph(state.subject, {
    bold: true,
    afterMm: state.verticalSpacing.subjectSalutation,
    keepWithNextLines: 1,
    kind: "subject",
  });
  flow.writeParagraph(state.salutation, {
    afterMm: state.verticalSpacing.salutationBody,
    kind: "salutation",
  });

  const bodyParagraphs = splitParagraphs(state.bodyText);
  bodyParagraphs.forEach((paragraph, index) => {
    flow.writeParagraph(paragraph, {
      afterMm: index === bodyParagraphs.length - 1 ? state.verticalSpacing.bodyClosing : 4.2,
      kind: "body",
    });
  });

  flow.writeParagraph(state.closing, {
    afterMm: state.verticalSpacing.closingSignature,
    keepWithNextLines: 1,
    kind: "closing",
  });
  flow.writeParagraph(state.senderName, { afterMm: 4.2, kind: "signature" });

  const attachments = splitLines(state.attachments);
  if (attachments.length) {
    flow.addSpace(8);
    flow.writeParagraph("Anlagen", { bold: true, afterMm: 2.5, keepWithNextLines: 1, kind: "attachments-title" });
    attachments.forEach((attachment) => {
      flow.writeParagraph(attachment, { afterMm: 2.5, kind: "attachment" });
    });
  }

  diagnostics.pageCount = pdfDocument.getPageCount();
  drawPageNumbers(pdfDocument, fonts.regular, libraries.rgb, diagnostics.pageCount);
  const bytes = await pdfDocument.save({ useObjectStreams: true });
  return { bytes, diagnostics };
}

function createFlowWriter({ pdfDocument, firstPage, fonts, color, diagnostics, startTopMm }) {
  let currentPage = firstPage;
  let pageIndex = 0;
  let cursorTopMm = startTopMm;
  const fontSizePt = 11;
  const lineHeightMm = ptToMm(fontSizePt * 1.35);

  const newPage = () => {
    currentPage = addPage(pdfDocument, diagnostics);
    pageIndex += 1;
    cursorTopMm = PAGE_GEOMETRY.continuationTopMm;
  };

  const ensureSpace = (neededMm) => {
    if (cursorTopMm + neededMm <= PAGE_GEOMETRY.bottomMm) return;
    newPage();
  };

  const writeParagraph = (text, options = {}) => {
    if (!String(text || "").trim()) return;
    const font = options.bold ? fonts.semibold : fonts.regular;
    const measure = (value, size) => font.widthOfTextAtSize(value, size);
    const lines = wrapText(text, PAGE_GEOMETRY.contentWidthMm, fontSizePt, { measure, bold: Boolean(options.bold) });
    const keepLines = Math.min(lines.length, Math.max(2, 1 + (options.keepWithNextLines || 0)));
    ensureSpace(keepLines * lineHeightMm);

    lines.forEach((line) => {
      ensureSpace(lineHeightMm);
      drawTextTop(currentPage, line, {
        xMm: PAGE_GEOMETRY.contentLeftMm,
        topMm: cursorTopMm,
        font,
        fontSizePt,
        color,
      });
      diagnostics.commands.push({
        pageIndex,
        kind: options.kind || "text",
        text: line,
        topMm: roundMm(cursorTopMm),
        bottomMm: roundMm(cursorTopMm + lineHeightMm),
      });
      cursorTopMm += lineHeightMm;
    });
    cursorTopMm += Number(options.afterMm) || 0;
  };

  const addSpace = (heightMm) => {
    cursorTopMm += Number(heightMm) || 0;
  };

  return { writeParagraph, addSpace };
}

function drawFirstPage(pdfPage, state, layout, fonts, rgb, diagnostics) {
  const grey = rgb(0.467, 0.467, 0.467);
  const dark = rgb(0.125, 0.137, 0.153);

  if (state.showMarks) drawFoldMarks(pdfPage, rgb);
  if (state.showPunch) drawPunchMark(pdfPage, rgb);

  const senderLine = senderWindowLine(state);
  const senderFit = fitSingleLine(senderLine, {
    widthMm: 85,
    maxPt: 8,
    minPt: 6,
    measure: (text, size) => fonts.regular.widthOfTextAtSize(text, size),
  });
  if (!senderFit.fits) {
    throw new PdfLayoutError("Die Absenderzeile ist zu lang. Bitte kürzen oder auf wesentliche Angaben beschränken.", "sender-overflow");
  }

  drawTextTop(pdfPage, senderLine, {
    xMm: 20,
    topMm: layout.senderTopMm + Math.max(0, (layout.senderHeightMm - ptToMm(senderFit.fontSizePt * 1.2)) / 2),
    font: fonts.regular,
    fontSizePt: senderFit.fontSizePt,
    color: grey,
  });
  if (senderLine) {
    pdfPage.drawLine({
      start: { x: mmToPt(20), y: topMmToPdfY(layout.senderTopMm + layout.senderBaselineOffsetMm + 0.9) },
      end: {
        x: mmToPt(20) + Math.min(mmToPt(85), senderFit.widthPt),
        y: topMmToPdfY(layout.senderTopMm + layout.senderBaselineOffsetMm + 0.9),
      },
      thickness: 0.25,
      color: grey,
    });
  }

  const addressFit = fitAddressBlock(state.recipient, {
    widthMm: layout.addressWidthMm,
    heightMm: layout.addressHeightMm,
    maxPt: 11,
    minPt: 8,
    measure: (text, size) => fonts.regular.widthOfTextAtSize(text, size),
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
      measure: (text, size) => fonts.regular.widthOfTextAtSize(text, size),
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
  const widthMm = 65;
  const maxHeightMm = Math.max(18, layout.dateTopMm - layout.infoTopMm - 2);
  const sourceLines = [
    ...senderPlainLines(state).map((text) => ({ text, kind: "sender-info" })),
    ...informationBlockRows(state).map(([label, value]) => ({ text: `${label}  ${value}`, kind: "reference" })),
  ];

  let fontSizePt = 8;
  let lineHeightMm = 3.45;
  let lines = wrapInfoLines(sourceLines, widthMm, fontSizePt, fonts.regular);
  if (lines.length * lineHeightMm > maxHeightMm) {
    fontSizePt = 7;
    lineHeightMm = 3;
    lines = wrapInfoLines(sourceLines, widthMm, fontSizePt, fonts.regular);
  }
  if (lines.length * lineHeightMm > maxHeightMm) {
    throw new PdfLayoutError("Der Informationsblock enthält zu viele oder zu lange Angaben.", "info-overflow");
  }

  lines.forEach((line, index) => {
    const textWidthPt = fonts.regular.widthOfTextAtSize(line.text, fontSizePt);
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

function wrapInfoLines(lines, widthMm, fontSizePt, font) {
  const measure = (text, size) => font.widthOfTextAtSize(text, size);
  return lines.flatMap((line) =>
    wrapText(line.text, widthMm, fontSizePt, { measure }).map((text) => ({ text, kind: line.kind })),
  );
}

function drawFoldMarks(pdfPage, rgb) {
  const color = rgb(0.69, 0.69, 0.69);
  drawHorizontalMark(pdfPage, 105, 5, color, 0.25);
  drawHorizontalMark(pdfPage, 210, 5, color, 0.25);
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

function drawPageNumbers(pdfDocument, font, rgb, pageCount) {
  if (pageCount <= 1) return;
  pdfDocument.getPages().forEach((pdfPage, index) => {
    const label = `Seite ${index + 1} von ${pageCount}`;
    const size = 8;
    const width = font.widthOfTextAtSize(label, size);
    pdfPage.drawText(label, {
      x: mmToPt(190) - width,
      y: mmToPt(10),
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

function drawTextTop(pdfPage, text, options) {
  if (!text) return;
  pdfPage.drawText(text, {
    x: mmToPt(options.xMm),
    y: topMmToPdfY(options.topMm) - options.fontSizePt,
    size: options.fontSizePt,
    font: options.font,
    color: options.color,
  });
}

async function resolveLibraries(options) {
  if (options.PDFDocument && options.rgb && options.fontkit) {
    return { PDFDocument: options.PDFDocument, rgb: options.rgb, fontkit: options.fontkit };
  }
  if (globalThis.PDFLib?.PDFDocument && globalThis.PDFLib?.rgb && globalThis.fontkit) {
    return { PDFDocument: globalThis.PDFLib.PDFDocument, rgb: globalThis.PDFLib.rgb, fontkit: globalThis.fontkit };
  }
  if (!libraryPromise) {
    libraryPromise = Promise.all([import("pdf-lib"), import("@pdf-lib/fontkit")]).then(([pdfLib, fontkitModule]) => ({
      PDFDocument: pdfLib.PDFDocument,
      rgb: pdfLib.rgb,
      fontkit: fontkitModule.default || fontkitModule,
    }));
  }
  return libraryPromise;
}

async function resolveFontBytes(options) {
  if (options.fontBytes?.regular && options.fontBytes?.semibold) return options.fontBytes;
  if (!browserFontBytesPromise) {
    browserFontBytesPromise = Promise.all([
      fetch(new URL("./assets/fonts/source-sans-3-400.ttf", import.meta.url)).then(assertFontResponse),
      fetch(new URL("./assets/fonts/source-sans-3-600.ttf", import.meta.url)).then(assertFontResponse),
    ]).then(([regular, semibold]) => ({ regular, semibold }));
  }
  return browserFontBytesPromise;
}

async function assertFontResponse(response) {
  if (!response.ok) {
    throw new PdfLayoutError("Die PDF-Schrift konnte nicht geladen werden.", "font-load");
  }
  return new Uint8Array(await response.arrayBuffer());
}

function assertSupportedCharacters(state, fonts) {
  const regularSet = new Set(fonts.regular.getCharacterSet());
  const semiboldSet = new Set(fonts.semibold.getCharacterSet());
  const regularTexts = [
    senderWindowLine(state),
    state.recipient,
    ...senderPlainLines(state),
    ...informationBlockRows(state).flat(),
    standardDateLine(state),
    state.salutation,
    state.bodyText,
    state.closing,
    state.senderName,
    state.attachments,
  ];
  const boldTexts = [state.subject, "Anlagen"];
  const unsupported = [
    ...unsupportedCharacters(regularTexts.join("\n"), regularSet),
    ...unsupportedCharacters(boldTexts.join("\n"), semiboldSet),
  ];
  if (unsupported.length) {
    const shown = [...new Set(unsupported)].slice(0, 8).join(" ");
    throw new PdfLayoutError(
      `Die eingebettete Schrift unterstützt folgende Zeichen nicht: ${shown}. Bitte ersetze diese Zeichen für den PDF-Export.`,
      "unsupported-characters",
    );
  }
}

function unsupportedCharacters(text, characterSet) {
  return Array.from(text).filter((character) => {
    const codePoint = character.codePointAt(0);
    return !/\s/u.test(character) && !characterSet.has(codePoint);
  });
}

function normalizeState(letterState) {
  const source = letterState && typeof letterState === "object" ? letterState : {};
  const stringValue = (key) => (source[key] == null ? "" : String(source[key]));
  const layoutMode = source.layoutMode === "formA" ? "formA" : "formB";
  return {
    layoutMode,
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
    verticalSpacing: normalizeVerticalSpacing(source.verticalSpacing, layoutMode),
  };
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
    dateSubject: roundMm(layout.contentTopMm - (layout.dateTopMm + 5)),
    subjectSalutation: 8,
    salutationBody: 4.2,
    bodyClosing: 8,
    closingSignature: 20,
  };
}

function senderWindowLine(state) {
  return state.senderWindowLine || [state.senderName, state.senderStreet, state.senderCity].filter(Boolean).join(" · ");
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
  return [state.senderStreet, state.senderCity, state.senderContact].filter(Boolean);
}

function standardDateLine(state) {
  return [state.place, formatDate(state.date)].filter(Boolean).join(", ");
}

function formatDate(value) {
  if (!isValidIsoDate(value)) return "";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function topMmToPdfY(value) {
  return mmToPt(PAGE_GEOMETRY.heightMm - value);
}

function roundMm(value) {
  return Math.round(Number(value) * 100) / 100;
}
