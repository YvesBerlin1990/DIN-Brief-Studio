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
    senderTopMm: 19.3,
    senderHeightMm: 12.7,
    senderBaselineOffsetMm: 7.2,
    addressLeftMm: 25,
    addressTopMm: 49.7,
    addressWidthMm: 80,
    addressHeightMm: 27.3,
    dateTopMm: 77,
    infoTopMm: 32,
    contentTopMm: 92,
  }),
  formB: Object.freeze({
    senderTopMm: 45,
    senderHeightMm: 5,
    senderBaselineOffsetMm: 3.6,
    addressLeftMm: 25,
    addressTopMm: 62.7,
    addressWidthMm: 80,
    addressHeightMm: 27.3,
    dateTopMm: 85,
    infoTopMm: 50,
    contentTopMm: 98.46,
  }),
});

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

const placeholderPattern = /\[[^\]\n]{2,100}\]|\b(?:zum|bis|ab|vom|am)\s+\.{3,}|\.{3,}/giu;

export function splitLines(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function splitParagraphs(value) {
  return String(value || "")
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.replace(/\r?\n/g, " ").trim())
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
  const sourceLines = String(text || "").split(/\r?\n/);
  const output = [];

  for (const sourceLine of sourceLines) {
    const trimmed = sourceLine.trim();
    if (!trimmed) {
      output.push("");
      continue;
    }

    const words = trimmed.split(/\s+/u);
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
  const widthMm = options.widthMm ?? 80;
  const heightMm = options.heightMm ?? 27.3;
  const maxPt = options.maxPt ?? 11;
  const minPt = options.minPt ?? 8;
  const lineHeightFactor = options.lineHeightFactor ?? 1.25;
  const measure = options.measure || defaultMeasureTextPt;

  for (let fontSizePt = maxPt; fontSizePt >= minPt - 0.001; fontSizePt -= 0.25) {
    const roundedSize = Math.round(fontSizePt * 100) / 100;
    const lines = wrapText(recipient, widthMm, roundedSize, { measure });
    const lineHeightMm = ptToMm(roundedSize * lineHeightFactor);
    const usedHeightMm = lines.length * lineHeightMm;
    if (lines.length > 0 && usedHeightMm <= heightMm + 0.01) {
      return {
        fits: true,
        lines,
        fontSizePt: roundedSize,
        lineHeightMm,
        usedHeightMm,
      };
    }
  }

  const lines = wrapText(recipient, widthMm, minPt, { measure });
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
  const widthMm = options.widthMm ?? 85;
  const maxPt = options.maxPt ?? 8;
  const minPt = options.minPt ?? 6;
  const measure = options.measure || defaultMeasureTextPt;
  const maxWidthPt = mmToPt(widthMm);
  const measuredAtMax = measure(text, maxPt, false);
  if (!text || measuredAtMax <= maxWidthPt) {
    return { fits: true, fontSizePt: maxPt, widthPt: measuredAtMax };
  }
  const fitted = Math.floor((maxPt * maxWidthPt * 10) / measuredAtMax) / 10;
  const fontSizePt = Math.max(minPt, fitted);
  const widthPt = measure(text, fontSizePt, false);
  return { fits: widthPt <= maxWidthPt + 0.1, fontSizePt, widthPt };
}

export function estimateFlowPageCount(state, options = {}) {
  const layout = FORM_LAYOUTS[state?.layoutMode] || FORM_LAYOUTS.formB;
  const fontSizePt = 11;
  const lineHeightMm = ptToMm(fontSizePt * 1.35);
  const measure = options.measure || defaultMeasureTextPt;
  const spacing = state?.verticalSpacing || {};
  const blocks = [
    [state?.subject, true, Number(spacing.subjectSalutation) || 8],
    [state?.salutation, false, Number(spacing.salutationBody) || 4.2],
    ...splitParagraphs(state?.bodyText).map((paragraph, index, paragraphs) => [
      paragraph,
      false,
      index === paragraphs.length - 1 ? Number(spacing.bodyClosing) || 8 : 4.2,
    ]),
    [state?.closing, false, Number(spacing.closingSignature) || 20],
    [state?.senderName, false, 4.2],
  ];
  if (splitLines(state?.attachments).length) {
    blocks.push(["Anlagen", true, 4.2], ...splitLines(state.attachments).map((line) => [line, false, 4.2]));
  }

  let pageCount = 1;
  let cursorTopMm = layout.dateTopMm + 5 + (Number(spacing.dateSubject) || 8);
  for (const [text, bold, afterMm] of blocks) {
    if (!text) continue;
    const lines = wrapText(text, PAGE_GEOMETRY.contentWidthMm, fontSizePt, { bold, measure });
    for (const line of lines) {
      if (cursorTopMm + lineHeightMm > PAGE_GEOMETRY.bottomMm) {
        pageCount += 1;
        cursorTopMm = PAGE_GEOMETRY.continuationTopMm;
      }
      if (line || lines.length === 1) cursorTopMm += lineHeightMm;
    }
    cursorTopMm += afterMm;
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
