import { normalizeTypography, normalizeBodyDocument, bodyBlocks, wrapStyledRuns } from './letter-text.js';

export const POINTS_PER_MM = 72 / 25.4;

export const PAGE_GEOMETRY = Object.freeze({
  widthMm: 210,
  heightMm: 297,
  contentLeftMm: 25,
  contentWidthMm: 165,
  continuationTopMm: 25,
  bottomMm: 277,
});

export const FORM_LAYOUTS = Object.freeze({
  formA: Object.freeze({
    addressWindowTopMm: 27,
    senderLeftMm: 25,
    senderWidthMm: 80,
    senderTopMm: 39.7,
    senderHeightMm: 5,
    senderBaselineOffsetMm: 3.6,
    addressLeftMm: 25,
    addressTopMm: 44.7,
    addressWidthMm: 80,
    addressHeightMm: 27.3,
    dateTopMm: 67,
    infoTopMm: 32,
    contentTopMm: 80.46,
    foldMarksMm: Object.freeze([87, 192]),
  }),
  formB: Object.freeze({
    addressWindowTopMm: 45,
    senderLeftMm: 25,
    senderWidthMm: 80,
    senderTopMm: 57.7,
    senderHeightMm: 5,
    senderBaselineOffsetMm: 3.6,
    addressLeftMm: 25,
    addressTopMm: 62.7,
    addressWidthMm: 80,
    addressHeightMm: 27.3,
    dateTopMm: 85,
    infoTopMm: 50,
    contentTopMm: 98.46,
    foldMarksMm: Object.freeze([105, 210]),
  }),
});

const spacingLimits={dateSubject:[2,36],subjectSalutation:[2,30],salutationBody:[2,24],bodyClosing:[4,42],closingSignature:[8,60]};
export function standardVerticalSpacing(layoutMode){
  const layout=FORM_LAYOUTS[layoutMode]||FORM_LAYOUTS.formB;
  return {dateSubject:Math.round((layout.contentTopMm-layout.dateTopMm-5)*100)/100,subjectSalutation:8,salutationBody:4.2,bodyClosing:11.2,closingSignature:22};
}
export function normalizeVerticalSpacing(value,layoutMode){
  let source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  const fallback=standardVerticalSpacing(layoutMode),legacy={...fallback,dateSubject:10};
  if(layoutMode==='formA'&&Object.keys(legacy).every(key=>Math.abs(Number(source[key])-legacy[key])<0.001))source={...source,dateSubject:fallback.dateSubject};
  return Object.fromEntries(Object.entries(spacingLimits).map(([key,[min,max]])=>{const parsed=Number.parseFloat(String(source[key]??fallback[key]).replace(',','.'));const next=Number.isFinite(parsed)?parsed:fallback[key];return [key,Math.round(Math.min(max,Math.max(min,next))*100)/100];}));
}

const LEGACY_EXAMPLE_CONTENT = Object.freeze({
  senderName: "Max Mustermann",
  senderWindowLine: "Max Mustermann · Musterstraße 12 · 12345 Musterstadt",
  senderStreet: "Musterstraße 12",
  senderCity: "12345 Musterstadt",
  senderContact: "max@example.de",
  recipient: "Firma Beispiel GmbH\nAbteilung Kundenservice\nBeispielweg 8\n54321 Beispielstadt",
  subject: "Ihr Schreiben vom ...",
  salutation: "Sehr geehrte Damen und Herren,",
  bodyText:
    "hiermit wende ich mich an Sie, weil ...\n\nBitte bestätigen Sie mir den Eingang dieses Schreibens schriftlich.\n\nFür Rückfragen stehe ich Ihnen gern zur Verfügung.",
  closing: "Mit freundlichen Grüßen",
});

const PLACEHOLDER_FIELDS = [
  "recipient",
  "senderName",
  "senderWindowLine",
  "senderStreet",
  "senderCity",
  "senderCountry",
  "senderContact",
  "customerId",
  "contractId",
  "theirReference",
  "ourReference",
  "attachments",
  "place",
  "subject",
  "salutation",
  "bodyText",
  "closing",
];

const placeholderPattern = /\[[^\]\n]{2,100}\]|\b(?:zum|bis|ab|vom|am)\s+(?:\.{3,}|…)|\.{3,}|…/giu;

export function splitLines(value) {
  return String(value || "")
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function splitParagraphs(value) {
  return String(value || "")
    .split(/(?:\r\n?|\n)\s*(?:\r\n?|\n)/)
    .map((paragraph) => paragraph.replace(/\r\n?|\n/g, " ").trim())
    .filter(Boolean);
}

export function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function findUnresolvedPlaceholders(state) {
  const results = [];
  for (const field of PLACEHOLDER_FIELDS) {
    const value = String(state?.[field] || "");
    for (const match of value.matchAll(placeholderPattern)) {
      results.push({ field, value: match[0], index: match.index ?? 0 });
    }
  }
  return results;
}

export function defaultMeasureTextPt(text, fontSizePt, bold = false) {
  let units = 0;
  for (const character of Array.from(String(text || ""))) {
    if (/\s/u.test(character)) units += 0.28;
    else if (/[ilI1.,:;'|!]/u.test(character)) units += 0.27;
    else if (/[mwMW@%&#]/u.test(character)) units += 0.86;
    else if (/[A-ZÄÖÜẞ]/u.test(character)) units += 0.64;
    else if (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(character)) units += 1;
    else units += 0.53;
  }
  return units * fontSizePt * (bold ? 1.035 : 1);
}

export function wrapText(text, widthMm, fontSizePt, options = {}) {
  const measure = options.measure || defaultMeasureTextPt;
  const bold = Boolean(options.bold);
  const maxWidthPt = mmToPt(widthMm);
  const sourceLines = String(text || "").split(/\r\n?|\n/);
  const output = [];

  for (const sourceLine of sourceLines) {
    const trimmed = sourceLine.trim();
    if (!trimmed) {
      output.push("");
      continue;
    }

    const words = trimmed.split(/[^\S\u00a0\u202f]+/u);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || measure(candidate, fontSizePt, bold) <= maxWidthPt) {
        current = candidate;
        if (measure(current, fontSizePt, bold) <= maxWidthPt) continue;
      }

      if (current !== word) {
        output.push(current);
        current = "";
      }

      if (measure(word, fontSizePt, bold) <= maxWidthPt) {
        current = word;
        continue;
      }

      const chunks = splitOverlongToken(word, maxWidthPt, fontSizePt, bold, measure);
      output.push(...chunks.slice(0, -1));
      current = chunks.at(-1) || "";
    }

    if (current) output.push(current);
  }

  return output;
}

export function fitAddressBlock(recipient, options = {}) {
  const postalAddress=splitLines(recipient).join('\n');
  const widthMm = options.widthMm ?? 80;
  const heightMm = options.heightMm ?? 27.3;
  const maxPt = options.maxPt ?? 11;
  const minPt = options.minPt ?? 8;
  const lineHeightFactor = options.lineHeightFactor ?? 1.25;
  const maxLines = options.maxLines ?? 6;
  const measure = options.measure || defaultMeasureTextPt;

  for (let fontSizePt = maxPt; fontSizePt >= minPt - 0.001; fontSizePt -= 0.25) {
    const roundedSize = Math.round(fontSizePt * 100) / 100;
    const lines = wrapText(postalAddress, widthMm, roundedSize, { measure });
    const lineHeightMm = ptToMm(roundedSize * lineHeightFactor);
    const usedHeightMm = lines.length * lineHeightMm;
    if (lines.length > 0 && lines.length <= maxLines && usedHeightMm <= heightMm + 0.01) {
      return {
        fits: true,
        lines,
        fontSizePt: roundedSize,
        lineHeightMm,
        usedHeightMm,
      };
    }
  }

  const lines = wrapText(postalAddress, widthMm, minPt, { measure });
  const lineHeightMm = ptToMm(minPt * lineHeightFactor);
  return {
    fits: false,
    lines,
    fontSizePt: minPt,
    lineHeightMm,
    usedHeightMm: lines.length * lineHeightMm,
  };
}

export function fitSingleLine(text, options = {}) {
  const widthMm = options.widthMm ?? 80;
  const maxPt = options.maxPt ?? 8;
  const minPt = options.minPt ?? 8;
  const measure = options.measure || defaultMeasureTextPt;
  const bold = Boolean(options.bold);
  const maxWidthPt = mmToPt(widthMm);
  const measuredAtMax = measure(text, maxPt, bold);
  if (!text || measuredAtMax <= maxWidthPt) {
    return { fits: true, fontSizePt: maxPt, widthPt: measuredAtMax };
  }
  const fitted = Math.floor((maxPt * maxWidthPt * 10) / measuredAtMax) / 10;
  const fontSizePt = Math.max(minPt, fitted);
  const widthPt = measure(text, fontSizePt, bold);
  return { fits: widthPt <= maxWidthPt + 0.1, fontSizePt, widthPt };
}

export function fitInformationBlock(rows,layoutMode,measure=defaultMeasureTextPt) {
  const layout=FORM_LAYOUTS[layoutMode]||FORM_LAYOUTS.formB;
  const fontSizePt=8,lineHeightMm=3.45,widthMm=65,heightMm=Math.max(18,layout.dateTopMm-layout.infoTopMm-2);
  const lines=rows.flatMap(row=>wrapText(row.text,widthMm,fontSizePt,{measure}).map(text=>({...row,text})));
  return {fontSizePt,lineHeightMm,widthMm,heightMm,topMm:layout.infoTopMm,leftMm:125,lines,usedHeightMm:lines.length*lineHeightMm,fits:lines.length*lineHeightMm<=heightMm+0.001};
}

export function estimateFlowPageCount(state, options = {}) {
  const layout = FORM_LAYOUTS[state?.layoutMode] || FORM_LAYOUTS.formB;
  const fontSizePt = normalizeTypography(state).fontSizePt;
  const lineHeightMm = ptToMm(fontSizePt * normalizeTypography(state).lineHeightFactor);
  const measure = options.measure || defaultMeasureTextPt;
  const spacing = state?.verticalSpacing || {};
  const blocks = [
    { runs:[{text:state?.subject || '',bold:true}], afterMm:Number(spacing.subjectSalutation)||8 },
    { runs:[{text:state?.salutation || ''}], afterMm:Number(spacing.salutationBody)||4.2 },
    ...bodyBlocks(normalizeBodyDocument(state?.bodyDocument,state?.bodyText||''),{fontSizePt,measure:(text,size,run)=>measure(text,size,Boolean(run?.bold))}).map((block,index,blocks)=>({
      ...block,afterMm:index===blocks.length-1?Number(spacing.bodyClosing)||8:block.list&&blocks[index+1]?.list?1.5:4.2,
    })),
    { runs:[{text:state?.closing||''}], afterMm:Number(spacing.closingSignature)||20 },
    { runs:[{text:state?.senderName||''}], afterMm:4.2 },
  ];
  if (splitLines(state?.attachments).length) {
    blocks.push({runs:[{text:'Anlagen',bold:true}],afterMm:4.2},...splitLines(state.attachments).map(line=>({runs:[{text:line}],afterMm:4.2})));
  }

  let pageCount = 1;
  let cursorTopMm = layout.dateTopMm + 5 + (Number(spacing.dateSubject) || 8);
  for (const block of blocks) {
    if (!block.runs.some(run=>run.text)) continue;
    const lines = wrapStyledRuns(block.runs, mmToPt(PAGE_GEOMETRY.contentWidthMm-(block.indentMm||0)), fontSizePt, (text,size,run)=>measure(text,size,run.bold));
    for (const line of lines) {
      if (cursorTopMm + lineHeightMm > PAGE_GEOMETRY.bottomMm) {
        pageCount += 1;
        cursorTopMm = PAGE_GEOMETRY.continuationTopMm;
      }
      if (line || lines.length === 1) cursorTopMm += lineHeightMm;
    }
    cursorTopMm += block.afterMm;
  }
  return pageCount;
}

export function hasMeaningfulDraft(state) {
  return ["recipient", "senderName", "senderWindowLine", "subject", "bodyText", "attachments"].some(
    (field) => Boolean(String(state?.[field] || "").trim()),
  );
}

export function stripLegacyExampleContent(state) {
  const source = state && typeof state === "object" && !Array.isArray(state) ? state : {};
  const isLegacyExampleDraft =
    matchesLegacyExample("recipient", source.recipient) ||
    matchesLegacyExample("bodyText", source.bodyText) ||
    (matchesLegacyExample("senderWindowLine", source.senderWindowLine) &&
      matchesLegacyExample("subject", source.subject));

  if (!isLegacyExampleDraft) return { ...source };

  const cleaned = { ...source };
  Object.entries(LEGACY_EXAMPLE_CONTENT).forEach(([field, example]) => {
    if (normalizeComparableText(cleaned[field]) === normalizeComparableText(example)) {
      cleaned[field] = "";
    }
  });
  return cleaned;
}

export function mmToPt(value) {
  return Number(value) * POINTS_PER_MM;
}

function matchesLegacyExample(field, value) {
  return normalizeComparableText(value) === normalizeComparableText(LEGACY_EXAMPLE_CONTENT[field]);
}

function normalizeComparableText(value) {
  return String(value || "")
    .replaceAll("\r\n", "\n")
    .trim();
}

export function ptToMm(value) {
  return Number(value) / POINTS_PER_MM;
}

function splitOverlongToken(word, maxWidthPt, fontSizePt, bold, measure) {
  const chunks = [];
  let current = "";
  for (const character of Array.from(word)) {
    const candidate = `${current}${character}`;
    if (current && measure(candidate, fontSizePt, bold) > maxWidthPt) {
      chunks.push(current);
      current = character;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
