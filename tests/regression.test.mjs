import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { readFile, mkdtemp, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";

import { accountStorageKey, migrateLegacyAccountStorage } from "../public/account-storage.js";
import { mapAuthErrorCode } from "../public/auth-client.js";
import { createDocxPackage, documentXml } from "../public/docx-export.js";
import {
  estimateFlowPageCount,
  findUnresolvedPlaceholders,
  fitAddressBlock,
  fitSingleLine,
  hasMeaningfulDraft,
  isValidIsoDate,
  stripLegacyExampleContent,
  wrapText,
} from "../public/letter-layout.js";
import { PdfLayoutError, createPdfArtifact } from "../public/pdf-export.js";

const execFileAsync = promisify(execFile);
const projectRoot = resolve(".");
const publicDir = resolve(projectRoot, "public");
const source = {
  app: await readFile(resolve(publicDir, "app.js"), "utf8"),
  templatesUi: await readFile(resolve(publicDir, "templates-ui.js"), "utf8"),
  authClient: await readFile(resolve(publicDir, "auth-client.js"), "utf8"),
  authUi: await readFile(resolve(publicDir, "auth-ui.js"), "utf8"),
  css: await readFile(resolve(publicDir, "styles.css"), "utf8"),
  docx: await readFile(resolve(publicDir, "docx-export.js"), "utf8"),
  firebase: await readFile(resolve(projectRoot, "firebase.json"), "utf8"),
  html: await readFile(resolve(publicDir, "index.html"), "utf8"),
  pdf: await readFile(resolve(publicDir, "pdf-export.js"), "utf8"),
  server: await readFile(resolve(projectRoot, "server.mjs"), "utf8"),
  shutdownWorker: await readFile(resolve(projectRoot, "docs/abschaltung-webversion/public/service-worker.js"), "utf8"),
  ui2026: await readFile(resolve(publicDir, "ui-2026.css"), "utf8"),
};
const fontBytes = {
  regular: await readFile(resolve(publicDir, "assets/fonts/source-sans-3-400.ttf")),
  semibold: await readFile(resolve(publicDir, "assets/fonts/source-sans-3-600.ttf")),
};

function sampleLetter(overrides = {}) {
  return {
    layoutMode: "formB",
    template: "frei",
    showMarks: true,
    showPunch: true,
    senderName: "Łukasz Černý",
    senderWindowLine: "Łukasz Černý · Świętojańska 12 · 12345 Köln",
    senderStreet: "Świętojańska 12",
    senderCity: "12345 Köln",
    senderContact: "test@example.de",
    recipient: "Firma Beispiel GmbH\nFrau Černý\nŚwiętojańska 8\n54321 Łódź",
    customerId: "KD-42",
    contractId: "",
    theirReference: "",
    ourReference: "",
    attachments: "",
    place: "Köln",
    date: "2026-07-24",
    subject: "Prüfung des Schreibens",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText: "dies ist ein vollständiger Testbrief.\n\nBitte bestätigen Sie mir die Bearbeitung schriftlich.",
    closing: "Mit freundlichen Grüßen",
    verticalSpacing: {
      dateSubject: 8.46,
      subjectSalutation: 8,
      salutationBody: 4.2,
      bodyClosing: 8,
      closingSignature: 20,
    },
    ...overrides,
  };
}

test("local server has valid syntax, local binding and safe URL parsing", async () => {
  await execFileAsync(process.execPath, ["--check", resolve(projectRoot, "server.mjs")]);
  assert.match(source.server, /process\.env\.HOST \|\| "127\.0\.0\.1"/);
  assert.match(source.server, /new URL\(request\.url \|\| "\/", "http:\/\/127\.0\.0\.1"\)/);
  assert.match(source.server, /\["GET", "HEAD"\]/);
});

test("local server survives a malformed Host header and serves security headers", async (context) => {
  const port = 43_000 + Math.floor(Math.random() * 1_000);
  const child = spawn(process.execPath, [resolve(projectRoot, "server.mjs")], {
    cwd: projectRoot,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  context.after(() => child.kill());

  await new Promise((resolveReady, reject) => {
    const timeout = setTimeout(() => reject(new Error("Serverstart hat zu lange gedauert.")), 5_000);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server wurde vorzeitig beendet (${code}).`));
    });
    child.stdout.on("data", (chunk) => {
      if (!String(chunk).includes("laeuft")) return;
      clearTimeout(timeout);
      resolveReady();
    });
  });

  const malformedResponse = await rawHttpRequest(
    port,
    "GET / HTTP/1.1\r\nHost: [\r\nConnection: close\r\n\r\n",
  );
  assert.match(malformedResponse, /^HTTP\/1\.1 200/m);
  assert.equal(child.exitCode, null);

  const response = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.match(response.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);

  const head = await fetch(`http://127.0.0.1:${port}/styles.css`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const post = await fetch(`http://127.0.0.1:${port}/`, { method: "POST" });
  assert.equal(post.status, 405);
});

test("date, placeholders and fit checks catch previously silent errors", () => {
  assert.equal(isValidIsoDate("2024-02-29"), true);
  assert.equal(isValidIsoDate("2025-02-29"), false);
  assert.equal(isValidIsoDate("2026-13-04"), false);

  const placeholders = findUnresolvedPlaceholders(
    sampleLetter({
      subject: "Bewerbung als ... / Bestellung [Bestellnummer]",
      bodyText: "Bitte zahlen Sie [Betrag] bis ... und beschreiben Sie [Beschreibung].",
    }),
  );
  assert.deepEqual(
    [...new Set(placeholders.map((item) => item.value))],
    ["...", "[Bestellnummer]", "[Betrag]", "bis ...", "[Beschreibung]"],
  );

  assert.equal(fitAddressBlock(sampleLetter().recipient).fits, true);
  assert.equal(
    fitAddressBlock(
      "Eine außerordentlich lange Firmenbezeichnung mit vielen zusätzlichen Organisationsbestandteilen\nAbteilung mit sehr langem Namen\nUnterabteilung und Ansprechperson mit langem Doppelnamen\nSehr lange Straßenbezeichnung 12345\nZusätzlicher Gebäudeteil\n12345 Eine Stadt mit sehr langem Namen\nDeutschland",
    ).fits,
    false,
  );
  assert.equal(fitSingleLine("Kurzname · Straße 1 · 12345 Ort").fits, true);
  assert.equal(fitSingleLine("Sehr ".repeat(80)).fits, false);
});

test("text wrapping splits overlong tokens without losing characters", () => {
  const token = "A".repeat(300);
  const lines = wrapText(token, 30, 11);
  assert.ok(lines.length > 1);
  assert.equal(lines.join(""), token);
});

test("PDF export paginates every line onto a valid A4 page", async () => {
  const bodyText = Array.from(
    { length: 48 },
    (_, index) =>
      `ABSATZ-${String(index + 1).padStart(2, "0")}: Łukasz Černý, Straße ẞ, Grüße aus Köln. Dies ist ein ausreichend langer Absatz für einen belastbaren Seitenumbruch.`,
  ).join("\n\n");
  const artifact = await createPdfArtifact(sampleLetter({ bodyText, attachments: "Anlage A" }), {
    PDFDocument,
    rgb,
    fontkit,
    fontBytes,
  });

  assert.ok(artifact.bytes.byteLength > 150_000);
  assert.ok(artifact.diagnostics.pageCount >= 3);
  assert.ok(artifact.diagnostics.pageCount <= 6);
  const loaded = await PDFDocument.load(artifact.bytes);
  assert.equal(loaded.getPageCount(), artifact.diagnostics.pageCount);

  const bodyCommands = artifact.diagnostics.commands.filter((command) => command.kind === "body");
  for (let index = 1; index <= 48; index += 1) {
    assert.ok(
      bodyCommands.some((command) => command.text.includes(`ABSATZ-${String(index).padStart(2, "0")}`)),
      `Absatz ${index} fehlt im PDF-Layout.`,
    );
  }
  artifact.diagnostics.commands
    .filter((command) => command.pageIndex > 0)
    .forEach((command) => {
      assert.ok(command.topMm >= 25);
      assert.ok(command.bottomMm <= 277.01);
    });
});

test("PDF export embeds Unicode fonts and refuses unsupported glyphs instead of replacing them", async () => {
  const unicodeState = sampleLetter({
    subject: "Łukasz Černý – Grüße mit ẞ",
    bodyText: "Polnisch: Świętojańska und Łódź.\n\nKyrillisch: Привет и Москва.",
  });
  const artifact = await createPdfArtifact(unicodeState, { PDFDocument, rgb, fontkit, fontBytes });
  assert.ok(artifact.diagnostics.commands.some((command) => command.text.includes("Привет")));
  assert.match(source.pdf, /embedLetterFont\(pdfDocument, fontBytes\.regular\)/);
  assert.doesNotMatch(source.pdf, /winAnsiBytes/);

  await assert.rejects(
    createPdfArtifact(sampleLetter({ bodyText: "Nicht vorhandenes Zeichen: 🧪" }), {
      PDFDocument,
      rgb,
      fontkit,
      fontBytes,
    }),
    (error) => error instanceof PdfLayoutError && error.code === "unsupported-characters",
  );
});

test("PDF and DOCX exports reject an overflowing address before creating a broken letter", async () => {
  const recipient = Array.from(
    { length: 10 },
    (_, index) => `Sehr lange Empfängerzeile ${index + 1} mit zusätzlichen Bestandteilen`,
  ).join("\n");
  await assert.rejects(
    createPdfArtifact(sampleLetter({ recipient }), { PDFDocument, rgb, fontkit, fontBytes }),
    (error) => error instanceof PdfLayoutError && error.code === "recipient-overflow",
  );
  assert.throws(() => documentXml(sampleLetter({ recipient })), /Empfängeranschrift/);
});

test("DOCX is a real Office package with DIN frames and configurable print marks", async () => {
  const blob = createDocxPackage(sampleLetter());
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(0, 2)), "PK");
  assert.ok(bytes.byteLength > 4_000);

  const xmlWithMarks = documentXml(sampleLetter());
  assert.match(xmlWithMarks, /w:hAnchor="page"/);
  assert.match(xmlWithMarks, /w:x="1417"/);
  assert.match(xmlWithMarks, /w:y="3555"/);
  assert.match(xmlWithMarks, /w:pBdr/);
  assert.match(xmlWithMarks, /w:val="dashed"/);

  const xmlWithoutMarks = documentXml(sampleLetter({ showMarks: false, showPunch: false }));
  assert.doesNotMatch(xmlWithoutMarks, /w:pBdr/);
});

test("account storage isolates users and migrates legacy data only once", () => {
  const data = new Map([
    ["letter", JSON.stringify({ subject: "Alt" })],
    ["profiles", JSON.stringify([{ id: "a", name: "Privat" }])],
  ]);
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };

  assert.notEqual(accountStorageKey("letter", "user-a"), accountStorageKey("letter", "user-b"));
  assert.equal(
    migrateLegacyAccountStorage(storage, "user-a", {
      markerKey: "migration",
      legacyKeys: [{ baseKey: "letter" }, { baseKey: "profiles" }],
    }),
    true,
  );
  assert.equal(JSON.parse(storage.getItem(accountStorageKey("letter", "user-a"))).subject, "Alt");
  assert.equal(storage.getItem("letter"), null);
  assert.equal(
    migrateLegacyAccountStorage(storage, "user-b", {
      markerKey: "migration",
      legacyKeys: [{ baseKey: "letter" }],
    }),
    false,
  );
  assert.equal(storage.getItem(accountStorageKey("letter", "user-b")), null);
  assert.match(source.app, /loadAccountData\(user\.uid\)/);
});

test("assistant remains available and covers six guided steps before applying", () => {
  assert.match(source.html, /id="startDialog"[^>]+aria-labelledby="startDialogTitle"/);
  assert.match(source.html, />Neuen Brief mit Assistent</);
  assert.match(source.html, />Neuen Brief selbst bearbeiten</);
  assert.match(source.html, /id="assistantDialog"[^>]+aria-labelledby="assistantDialogTitle"/);
  assert.equal((source.html.match(/data-assistant-step="/g) || []).length, 6);
  assert.match(source.html, /id="assistantSituation"[^>]*required/);
  assert.match(source.html, /id="assistantRequest"[^>]*required/);
  assert.match(source.html, /id="libraryPage"/);
  assert.match(source.app, /setActiveStep\("letter"\)/);
  assert.match(source.app, /Dein Brief ist vorbereitet/);
  assert.match(source.ui2026, /\.start-dialog\s*\{[^}]*height: fit-content;[^}]*max-height: calc\(100dvh - 32px\);[^}]*margin: auto;/);
  assert.match(source.ui2026, /\.start-dialog-shell\s*\{[^}]*align-content: start;[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(source.ui2026, /\.start-option\s*\{[^}]*min-height: 70px;[^}]*padding: 11px 14px;/);
  assert.match(
    source.ui2026,
    /\.assistant-dialog\s*\{[^}]*height: fit-content;[^}]*max-height: calc\(100dvh - 32px\);[^}]*margin: auto;[^}]*overflow: hidden;/,
  );
  assert.match(
    source.ui2026,
    /\.assistant-shell\s*\{[^}]*grid-template-rows: auto auto auto minmax\(0, 1fr\) auto;[^}]*min-height: 0;[^}]*overflow: hidden;/,
  );
  assert.match(source.ui2026, /\.assistant-head\s*\{[^}]*position: static;[^}]*margin: 0;/);
  assert.match(source.ui2026, /\.assistant-step\s*\{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(source.ui2026, /\.assistant-foot\s*\{[^}]*position: static;[^}]*margin: 0;/);
  assert.match(source.ui2026, /\.assistant-head\s*\{[^}]*grid-row: 1;/);
  assert.match(source.ui2026, /\.assistant-progress\s*\{[^}]*grid-row: 2;/);
  assert.match(source.ui2026, /\.assistant-message\s*\{[^}]*grid-row: 3;/);
  assert.match(source.ui2026, /\.assistant-step\s*\{[^}]*grid-row: 4;/);
  assert.match(source.ui2026, /\.assistant-foot\s*\{[^}]*grid-row: 5;/);
  assert.match(
    source.ui2026,
    /@media \(max-width: 700px\)[\s\S]*\.assistant-dialog\s*\{[^}]*width: calc\(100vw - 16px\);[^}]*height: fit-content;[^}]*max-height: calc\(100dvh - 16px\);[^}]*margin: auto;/,
  );
});

test("dialogs are named and destructive actions use an accessible confirmation dialog", () => {
  for (const id of ["fileDialog", "addressDialog", "detailsDialog"]) {
    assert.match(source.html, new RegExp(`id="${id}"[^>]+aria-labelledby="`));
  }
  assert.match(source.html, /id="confirmDialog"[^>]+aria-labelledby="confirmDialogTitle"/);
  assert.match(source.app, /await requestConfirmation\(\{/);
  assert.match(source.app, /Absender löschen/);
  assert.match(source.app, /Empfänger löschen/);
  assert.match(source.templatesUi, /Textbaustein löschen/);
  assert.match(source.app, /Neuen Brief beginnen/);
  assert.match(source.html, /id="fileDialog" class="studio-dialog file-dialog"/);
  assert.match(source.html, />Speichern und öffnen</);
  assert.match(source.html, />Briefdatei öffnen</);
  assert.match(source.html, />\s*Neuen Brief beginnen\s*</);
  assert.match(
    source.ui2026,
    /\.file-dialog\s*\{[^}]*height: fit-content;[^}]*max-height: calc\(100dvh - 32px\);[^}]*margin: auto;[^}]*overflow: hidden;/,
  );
  assert.match(
    source.ui2026,
    /\.file-dialog-shell\s*\{[^}]*grid-template-rows: auto minmax\(0, 1fr\) auto;[^}]*min-height: 0;[^}]*overflow: hidden;/,
  );
  assert.match(source.ui2026, /\.file-actions\s*\{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(
    source.ui2026,
    /@media \(max-width: 700px\)[\s\S]*\.file-dialog\s*\{[^}]*width: calc\(100vw - 16px\);[^}]*height: fit-content;[^}]*max-height: calc\(100dvh - 16px\);[^}]*margin: auto;/,
  );
  assert.match(source.html, /id="detailsForm"[\s\S]*id="cancelDetails"[\s\S]*>Änderungen verwerfen</);
  assert.match(source.html, /id="saveDetails"[^>]*type="submit"[\s\S]*>Änderungen speichern</);
  assert.match(source.app, /detailsDraftSnapshot = structuredClone\(state\)/);
  assert.match(source.app, /function saveDetailsEditing\(event\)/);
  assert.match(source.app, /function cancelDetailsEditing\(\)/);
  assert.match(source.app, /if \(detailsDraftSnapshot && elements\.detailsDialog\.open\)/);
  assert.match(source.ui2026, /\.details-shell\s*\{[\s\S]*grid-template-rows: auto minmax\(0, 1fr\) auto;[\s\S]*min-height: 0;/);
  assert.match(source.ui2026, /\.details-dialog\s*\{[^}]*height: auto;[^}]*padding: 0;/);
  assert.match(source.ui2026, /\.details-card-date \.details-field-grid\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(source.ui2026, /\.details-foot \.primary-action\s*\{[^}]*grid-column: auto;/);
});

test("live review checks actual fit, dates, placeholders and page count before export", () => {
  assert.match(source.app, /previewRecipient\.scrollHeight <= elements\.previewRecipient\.clientHeight/);
  assert.match(source.app, /findUnresolvedPlaceholders\(state\)/);
  assert.match(source.app, /const pageCount = currentPreviewPageCount/);
  assert.match(source.app, /button\.disabled = exportBlocked/);
  assert.match(source.app, /if \(!ensureExportReady\(\)\) return/);
  assert.match(source.app, /const \{ createPdfBlob \} = await loadPdfExporter\(\)/);
  assert.match(source.app, /await createPdfBlob\(state,assetExportOptions\(\)\)/);
  assert.match(source.app, /Fensterprüfung nicht möglich – Empfängeradresse fehlt/);
  assert.match(source.app, /shortLabel:[\s\S]*Für Fensterumschlag[\s\S]*Für Umschlag ohne Fenster[\s\S]*Empfängeradresse zu lang/);
  assert.doesNotMatch(source.html, /seal-mark/);
  assert.match(source.css, /\.recipient\s*\{[\s\S]*position: absolute;[\s\S]*top: 17\.7mm;[\s\S]*height: 27\.3mm;/);
});

test("legacy example letter is cleared and cannot satisfy the live review", () => {
  const cleaned = stripLegacyExampleContent({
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
    date: "2026-07-24",
    showMarks: true,
    showPunch: true,
  });

  for (const field of ["senderName", "senderWindowLine", "senderStreet", "senderCity", "senderContact", "recipient", "subject", "salutation", "bodyText", "closing"]) {
    assert.equal(cleaned[field], "", `${field} wurde nicht geleert.`);
  }
  assert.equal(hasMeaningfulDraft(cleaned), false);
  assert.match(source.app, /salutation: "",[\s\S]*bodyText: "",[\s\S]*closing: "",/);
  assert.match(source.app, /stripLegacyExampleContent\(isObjectRecord\(value\) \? value : \{\}\)/);
});

test("retired web version registers no service worker and ships only the shutdown worker", async () => {
  for (const file of ["pwa-bootstrap.js", "service-worker.js", "manifest.webmanifest"]) {
    await assert.rejects(readFile(resolve(publicDir, file)), `${file} darf nicht mehr ausgeliefert werden.`);
  }
  for (const file of ["DIN-Brief-Studio-starten.bat", "DIN-Brief-Studio-starten.vbs", "DIN-Brief-Studio-beenden.vbs"]) {
    await assert.rejects(readFile(resolve(projectRoot, file)), `${file} gehört zur früheren Browser-Version.`);
  }
  assert.doesNotMatch(source.html, /rel="manifest"|apple-touch-icon|pwa-bootstrap/);
  assert.doesNotMatch(source.app, /serviceWorker\.register/);
  assert.equal(JSON.parse(source.firebase).hosting, undefined);
  assert.match(source.shutdownWorker, /skipWaiting\(\)/);
  assert.match(source.shutdownWorker, /key\.startsWith\("din-brief-studio-"\)[\s\S]*caches\.delete\(key\)/);
  assert.match(source.shutdownWorker, /registration\.unregister\(\)/);
  assert.match(source.shutdownWorker, /client\.navigate\(client\.url\)/);
  assert.doesNotMatch(source.shutdownWorker, /addEventListener\("fetch"/);
  assert.match(source.app, /Du kannst deine Briefe weiter bearbeiten und speichern/);
});

test("account and cloud sync stay hidden and inactive until explicitly re-enabled", () => {
  assert.match(source.app, /const CLOUD_SYNC_ENABLED = false;/);
  assert.match(source.app, /const cloudAuth = CLOUD_SYNC_ENABLED \? await createCloudAuth\(/);
  assert.match(source.app, /if \(CLOUD_SYNC_ENABLED\) \{\s*syncManager = createSyncManager\(/);
  assert.match(source.app, /enterWorkspace\(CLOUD_SYNC_ENABLED \? [^)]*: LOCAL_USER\)/);
  assert.match(source.html, /<button class="icon-btn account-action"[^>]*data-open-dialog="accountDialog"[^>]*\bhidden>/);
});

test("login is locally bootstrapped, never submits natively and keeps useful error messages", () => {
  assert.match(source.app, /from "\.\/auth-client\.js"/);
  assert.doesNotMatch(source.app, /www\.gstatic\.com\/firebasejs/);
  assert.match(source.html, /id="authSubmitButton"[^>]*aria-busy="true"[^>]*disabled/);
  assert.match(source.authUi, /form\?\.addEventListener\([\s\S]*"submit"[\s\S]*event\.preventDefault\(\)/);
  assert.match(source.app, /document\.documentElement\.dataset\.authReady = "true"/);
  assert.match(source.authClient, /accounts:signInWithPassword/);
  assert.match(source.authClient, /accounts:signUp/);
  assert.match(source.authClient, /identitytoolkit\.googleapis\.com/);
  assert.equal(mapAuthErrorCode("INVALID_LOGIN_CREDENTIALS"), "auth/invalid-credential");
  assert.equal(mapAuthErrorCode("EMAIL_EXISTS"), "auth/email-already-in-use");
  assert.equal(mapAuthErrorCode("TOO_MANY_ATTEMPTS_TRY_LATER"), "auth/too-many-requests");
});

test("2026 interface keeps one calm design language across login, registration, workspace and assistant", () => {
  assert.match(source.html, /class="auth-layout"/);
  assert.match(source.html, /ui-2026\.css\?v=2026-11-09-15/);
  assert.match(
    source.ui2026,
    /\.letter-page \.address-window > \.recipient\s*\{[\s\S]*top: 17\.7mm;[\s\S]*height: 27\.3mm;/,
  );
  assert.match(source.ui2026, /\.auth-layout\s*\{/);
  assert.match(source.ui2026, /\.studio-topbar\s*\{/);
  assert.match(source.ui2026, /\.step-inspector\s*\{/);
  assert.match(source.ui2026, /\.assistant-dialog\s*\{/);
  assert.match(source.ui2026, /@media \(max-width: 700px\)/);
  assert.match(source.ui2026, /\[hidden\]\s*\{[\s\S]*display: none !important;/);
  assert.match(source.ui2026, /#bodyText\s*\{[\s\S]*field-sizing: content;/);
  assert.match(source.html, /<details class="spacing-editor">/);
  assert.match(source.html, /id="reviewDetails"/);
  assert.match(source.html, /id="reviewIssues"/);
  assert.match(source.app, /setAttribute\("aria-current", "step"\)/);
  assert.match(source.authUi, /classList\.toggle\("auth-register", isRegister\)/);
  assert.match(source.authUi, /login:\s*\{[\s\S]*title: "Willkommen zurück"/);
  assert.match(source.authUi, /register:\s*\{[\s\S]*title: "Konto erstellen"/);
  assert.match(source.authUi, /cardCopy\.textContent = content\.copy/);
  assert.match(source.authUi, /trust\.textContent = content\.trust/);
  assert.match(source.app, /const authModeContent = \{[\s\S]*title: "Willkommen zurück"[\s\S]*title: "Konto erstellen"/);
  assert.match(source.app, /elements\.authCardCopy\.textContent = content\.copy/);
  assert.match(source.app, /elements\.authTrust\.textContent = content\.trust/);
  assert.match(source.ui2026, /\.auth-brand\s*\{[^}]*width: 248px;/);
  assert.match(source.ui2026, /\.auth-title\s*\{[^}]*font-size: clamp\(1\.75rem, 2\.6vw, 2\.05rem\);/);
  assert.match(source.html, /<li><span aria-hidden="true">✓<\/span> Brief-Assistent<\/li>/);
  assert.match(source.ui2026, /\.auth-benefits\s*\{[^}]*display: flex;[^}]*gap: 10px 24px;/);
  assert.doesNotMatch(source.html, /<li><span aria-hidden="true">0[123]<\/span>/);
});

test("security headers and CSP work without inline scripts", () => {
  assert.match(source.server, /"X-Content-Type-Options": "nosniff"/);
  assert.match(source.server, /"Referrer-Policy": "strict-origin-when-cross-origin"/);
  assert.match(source.server, /script-src 'self' 'wasm-unsafe-eval';/);
  assert.doesNotMatch(source.server, /'unsafe-eval'/);
  assert.doesNotMatch(source.server, /www\.gstatic\.com/);
  assert.doesNotMatch(source.html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(source.html, /vendor\/pdf-lib-1\.17\.1\.min\.js/);
});

test("startup defers export libraries and coalesces autosave and preview work", () => {
  assert.doesNotMatch(source.app, /import \{ createPdfBlob[^}]*\} from "\.\/pdf-export\.js"/);
  assert.doesNotMatch(source.app, /import \{ createDocxBlob[^}]*\} from "\.\/docx-export\.js"/);
  assert.match(source.app, /loadDeferredScript\("vendor\/pdf-lib-1\.17\.1\.min\.js"/);
  assert.match(source.app, /loadDeferredScript\("vendor\/fontkit-1\.1\.1\.umd\.min\.js"/);
  assert.match(source.app, /import\(`\.\/pdf-export\.js\?v=\$\{ASSET_VERSION\}`\)/);
  assert.match(source.app, /function schedulePersist\(\)[\s\S]*AUTOSAVE_DELAY_MS/);
  assert.match(source.app, /function scheduleRender\(\)[\s\S]*requestAnimationFrame/);
  assert.match(source.app, /function updateOverflowWarning\(\)[\s\S]*paginatedPreview\?\.schedule\(\)/);
});

test("project import is size-limited and normalized before state changes", () => {
  assert.match(source.app, /file\.size>ARCHIVE_LIMIT/);
  assert.match(source.app, /parsed\.schemaVersion && parsed\.schemaVersion !== 1/);
  assert.match(source.app, /const letter=normalizeLetterData\(parsed\.letter\|\|parsed\)/);
  assert.match(source.app, /if \(!isValidIsoDate\(normalized\.date\)\)/);
});

test("recipe importers separate normal title lines after a completed recipe", async () => {
  const folder = await mkdtemp(join(tmpdir(), "din-brief-recipes-"));
  const docxPath = join(folder, "recipes.docx");
  const pythonOutput = join(folder, "python.json");
  const powershellOutput = join(folder, "powershell.json");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:p><w:r><w:t>Tomatensuppe</w:t></w:r></w:p>
  <w:p><w:r><w:t>Zutaten:</w:t></w:r></w:p>
  <w:p><w:r><w:t>- 4 Tomaten</w:t></w:r></w:p>
  <w:p><w:r><w:t>Zubereitung:</w:t></w:r></w:p>
  <w:p><w:r><w:t>1. Alles kochen.</w:t></w:r></w:p>
  <w:p><w:r><w:t>Waffeln</w:t></w:r></w:p>
  <w:p><w:r><w:t>Zutaten:</w:t></w:r></w:p>
  <w:p><w:r><w:t>- 200 g Mehl</w:t></w:r></w:p>
  <w:p><w:r><w:t>Zubereitung:</w:t></w:r></w:p>
  <w:p><w:r><w:t>1. Teig backen.</w:t></w:r></w:p>
</w:body></w:document>`;
  const zipScript = [
    "import sys, zipfile",
    `xml = ${JSON.stringify(document)}`,
    "with zipfile.ZipFile(sys.argv[1], 'w') as archive:",
    "    archive.writestr('word/document.xml', xml)",
  ].join("\n");
  await execFileAsync("python", ["-c", zipScript, docxPath]);

  await execFileAsync("python", [
    resolve(projectRoot, "tools/recipe-import/word_recipes_to_json.py"),
    docxPath,
    "-o",
    pythonOutput,
  ]);
  const pythonRecipes = JSON.parse(await readFile(pythonOutput, "utf8")).recipes;
  assert.deepEqual(
    pythonRecipes.map((recipe) => recipe.title),
    ["Tomatensuppe", "Waffeln"],
  );
  assert.deepEqual(pythonRecipes[1].ingredients, ["200 g Mehl"]);

  if (process.platform === "win32") {
    await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      resolve(projectRoot, "tools/recipe-import/Convert-WordRecipesToJson.ps1"),
      "-Docx",
      docxPath,
      "-Output",
      powershellOutput,
    ]);
    const powershellRecipes = JSON.parse((await readFile(powershellOutput, "utf8")).replace(/^\uFEFF/, "")).recipes;
    assert.deepEqual(
      powershellRecipes.map((recipe) => recipe.title),
      ["Tomatensuppe", "Waffeln"],
    );
  }
});

test("stylesheet keeps one top-level product header definition and no obsolete assets remain", async () => {
  assert.equal((source.css.match(/^\.studio-topbar\s*\{/gm) || []).length, 1);
  await assert.rejects(readFile(resolve(publicDir, "assets/din-brief-background.png")));
  await assert.rejects(readFile(resolve(publicDir, "din-brief-logo.svg")));
  await assert.rejects(readFile(resolve(publicDir, "app-icon.svg")));
});

test("long letters get a realistic page estimate instead of a false one-page status", () => {
  const state = sampleLetter({
    bodyText: Array.from({ length: 50 }, (_, index) => `Absatz ${index + 1}: ${"Langer Inhalt ".repeat(12)}`).join("\n\n"),
  });
  assert.ok(estimateFlowPageCount(state) >= 4);
});

function rawHttpRequest(port, requestText) {
  return new Promise((resolveResponse, reject) => {
    const socket = connect({ host: "127.0.0.1", port }, () => socket.write(requestText));
    let response = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      response += chunk;
    });
    socket.on("end", () => resolveResponse(response));
    socket.on("error", reject);
  });
}
