import {fillTemplateFields,findKnownTemplateFields} from './template-fields.js';
import { createPaginatedPreview, beginInlineEditing } from './paginated-preview.js';
import {createTemplatesPage} from "./templates-ui.js";
import {templates,templatePresentation,templateCategories,templateGuidance,templateReviewDate} from "./letter-templates.js";
import {
  createUserWithEmailAndPassword,
  createAuthClient,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "./auth-client.js";
import { accountStorageKey, migrateLegacyAccountStorage } from "./account-storage.js";
import { createWorkspaceStorage } from "./workspace-storage.js";
import { createDocument, readLibrary, parseWorkspaceArchive, importDocument, updateDocument, rememberVersion, restoreVersion, moveToTrash, restoreFromTrash } from "./document-library.js";
import { normalizeBodyDocument, bodyDocumentText, bodyDocumentHtml, bodyDocumentFromText, bodyBlocks, normalizeTypography } from "./letter-text.js";
import { createTextEditors } from "./text-editor.js";
import { createSpellingTools, normalizePersonalWords } from "./spelling.js";
import { normalizeDocumentExtras, normalizeLetterhead, letterheadLayout, normalizeLetterheads, letterAssetRefs, workspaceAssetRefs, ARCHIVE_LIMIT } from "./document-assets.js";
import { createAssetStore } from "./asset-storage.js";
import { createDocumentExtras } from "./document-extras.js";
import { normalizeAddressFields, effectiveSenderLine, buildSenderLine, senderInformationLines, letterInformationRows } from "./address-tools.js";
import { createAddressTools } from "./address-ui.js";
import { normalizeFiling, hasMeaningfulFiling, setDocumentFiling, queryDocuments, reminderLabel, reminderState, FILING_STATUSES, activityDate } from "./document-filing.js";
import { createFilingTools } from "./filing-ui.js";
import {isLibraryPlaceholder,renderLibraryRows,renderLibraryPreview} from "./library-view.js";
import { cloudConfig } from './cloud-config.js';
import { createCloudAuth } from './cloud-auth.js';
import { createSyncManager } from './sync-manager.js';
import { createAccountUI } from './account-ui.js';
import { canonicalJson } from './sync-data.js';
import { syncErrorMessage } from './cloud-transport.js';
import {
  FORM_LAYOUTS,
  normalizeVerticalSpacing,
  standardVerticalSpacing,
  estimateFlowPageCount,
  findUnresolvedPlaceholders,
  fitAddressBlock,
  fitSingleLine,
  fitInformationBlock,
  hasMeaningfulDraft,
  isValidIsoDate,
  stripLegacyExampleContent,
} from "./letter-layout.js";

const ASSET_VERSION = "2026-11-09-15";
const AUTOSAVE_DELAY_MS = 280;
const appStorage = await createWorkspaceStorage(globalThis.desktopBridge);
// Konto und Online-Abgleich sind vorübergehend ausgeblendet. Mit true werden beide wieder aktiv.
const CLOUD_SYNC_ENABLED = false;
const cloudConfiguration = CLOUD_SYNC_ENABLED ? await cloudConfig() : null;
const cloudAuth = CLOUD_SYNC_ENABLED ? await createCloudAuth(cloudConfiguration, {nativeApi: globalThis.desktopBridge}) : null;
const assetStore = await createAssetStore(globalThis.desktopBridge, () => currentUserId || "local");
const LETTERHEADS_KEY = "din-brief-studio.letterheads.v1";
const LIBRARY_KEY = "din-brief-studio.library.v1";
const ACTIVE_DOCUMENT_KEY = "din-brief-studio.activeDocument.v1";
const LOCAL_USER = { uid: "local", email: "Auf diesem Gerät" };
const PERSONAL_WORDS_KEY = "din-brief-studio.personalWords.v1";

const firebaseConfig = {
  apiKey: "AIzaSyBCruoAgro_CitMWZk4DsMj5MoRYSQxUps",
  authDomain: "din-brief-studio.firebaseapp.com",
  projectId: "din-brief-studio",
  storageBucket: "din-brief-studio.firebasestorage.app",
  messagingSenderId: "759256404614",
  appId: "1:759256404614:web:767c5514d86cf80e407707",
};

const STORAGE_KEY = "din-brief-studio.v2";
const SENDER_PROFILES_KEY = "din-brief-studio.senderProfiles.v1";
const RECIPIENTS_KEY = "din-brief-studio.recipients.v1";
const SNIPPETS_KEY = "din-brief-studio.snippets.v1";
const INSPECTOR_WIDTH_KEY = "din-brief-studio.inspectorWidth.v1";
const LEGACY_MIGRATION_KEY = "din-brief-studio.accountMigration.v1";

const inspectorWidthLimits = {
  min: 280,
  default: 440,
  max: 520,
};

const previewLayouts = FORM_LAYOUTS;

const spacingKeys = ["dateSubject", "subjectSalutation", "salutationBody", "bodyClosing", "closingSignature"];
const spacingLabels = {
  dateSubject: "Datum → Betreff",
  subjectSalutation: "Betreff → Anrede",
  salutationBody: "Anrede → Brieftext",
  bodyClosing: "Brieftext → Grußformel",
  closingSignature: "Grußformel → Unterschrift",
};
const spacingLimits = {
  dateSubject: [2, 36],
  subjectSalutation: [2, 30],
  salutationBody: [2, 24],
  bodyClosing: [4, 42],
  closingSignature: [8, 60],
};

const contextualSnippets = {
  default: [
    ["Eingang bestätigen", "Bitte bestätigen Sie mir den Eingang dieses Schreibens schriftlich."],
    ["Rückfragen ermöglichen", "Für Rückfragen stehe ich Ihnen gern zur Verfügung."],
  ],
  kuendigung: [
    ["Keine Werbung", "Bitte sehen Sie von Rückwerbeversuchen ab."],
    ["Einzugsermächtigung beenden", "Eine erteilte Einzugsermächtigung widerrufe ich zum Vertragsende."],
  ],
  widerspruch: [["Unterlagen anfordern", "Bitte übersenden Sie mir die vollständigen Unterlagen, auf denen Ihre Entscheidung beruht."]],
  reklamation: [["Frist zur Nacherfüllung", "Ich bitte um Nacherfüllung bis spätestens zum [Datum]."]],
  "frist-lieferung": [["Konkrete Nachfrist", "Ich setze Ihnen hierfür eine Nachfrist bis zum [Datum]."]],
  "unberechtigte-forderung": [["Nachweise anfordern", "Bitte legen Sie die Grundlage und Zusammensetzung der Forderung nachvollziehbar dar."]],
  "dsgvo-auskunft": [["Elektronische Antwort", "Bitte stellen Sie mir die Auskunft in einem gängigen elektronischen Format zur Verfügung."]],
};

const registeredMailTemplates = new Set(["kuendigung", "widerspruch", "frist-lieferung", "ruecktritt-kauf"]);

const initialData = {
  layoutMode: "formB",
  template: "frei",
  showMarks: true,
  showPunch: true,
  senderProfileName: "",
  senderName: "",
  senderWindowLine: "",
  senderStreet: "",
  senderCity: "",
  senderContact: "",
  recipientEntryName: "",
  recipient: "",
  customerId: "",
  contractId: "",
  theirReference: "",
  ourReference: "",
  attachments: "",
  ...normalizeDocumentExtras({}),
  ...normalizeAddressFields({}),
  place: "",
  date: toDateInputValue(new Date()),
  verticalSpacing: standardVerticalSpacing("formB"),
  subject: "",
  salutation: "",
  bodyText: "",
  bodyDocument: bodyDocumentFromText(""),
  bodyFont: "sans",
  bodyFontSize: 12,
  closing: "",
};

const fields = [
  "layoutMode",
  "template",
  "showMarks",
  "showPunch",
  "senderProfileName",
  "senderName",
  "senderWindowLine",
  "senderStreet",
  "senderCity",
  "senderContact",
  "recipientEntryName",
  "recipient",
  "customerId",
  "contractId",
  "theirReference",
  "ourReference",
  "attachments",
  "place",
  "date",
  "subject",
  "salutation",
  "bodyText",
  "bodyFont",
  "bodyFontSize",
  "closing",
];

const checkboxFields = new Set(["showMarks", "showPunch"]);

const elements = Object.fromEntries(
  [
    ...fields,
    "letterForm",
    "letterPage",
    "letterContent",
    "savePdf",
    "saveWord",
    "openPreview",
    "printLetter",
    "stageResizer",
    "resetSpacing",
    "distributeSpacing",
    "copyText",
    "shareEmail",
    "shareWhatsapp",
    "saveProject",
    "loadProject",
    "resetLetter",
    "authForm",
    "authTitle",
    "authCardCopy",
    "authEmail",
    "authPassword",
    "authPasswordConfirm",
    "authSubmitButton",
    "showLogin",
    "showRegister",
    "logoutButton",
    "authMessage",
    "authTrust",
    "accountEmail",
    "setToday",
    "senderProfile",
    "saveSenderProfile",
    "deleteSenderProfile",
    "recipientEntry",
    "saveRecipientEntry",
    "deleteRecipientEntry",
    "snippetSelect",
    "snippetName",
    "snippetText",
    "insertSnippet",
    "saveSnippet",
    "deleteSnippet",
    "status",
    "connectionStatus",
    "reviewSummary",
    "reviewScore",
    "reviewDetails",
    "reviewDetailsLabel",
    "reviewChecklist",
    "previewEnvelopeStatus",
    "previewSenderLine",
    "previewRecipient",
    "previewDateLine",
    "previewInfoBlock",
    "previewSubject",
    "previewSalutation",
    "previewBody",
    "previewClosing",
    "previewSignature",
    "previewAttachments",
    "previewPageGuides",
    "recipientPlausibility",
    "deadlinePlausibility",
    "registeredMailHint",
    "startAssistant",
    "startDialog",
    "continueDraft",
    "chooseAssistant",
    "chooseManual",
    "assistantDialog",
    "assistantForm",
    "closeAssistant",
    "assistantProgressText",
    "assistantProgressBar",
    "assistantMessage",
    "assistantTemplate",
    "assistantLayout",
    "assistantTemplateHint",
    "assistantSenderProfile",
    "assistantSenderName",
    "assistantSenderStreet",
    "assistantSenderCity",
    "assistantSenderContact",
    "assistantRecipientEntry",
    "assistantRecipient",
    "assistantCustomerId",
    "assistantContractId",
    "assistantTheirReference",
    "assistantOurReference",
    "assistantSubject",
    "assistantSalutation",
    "assistantSituation",
    "assistantRequest",
    "assistantDeadline",
    "assistantConfirmation",
    "assistantNotes",
    "assistantPlace",
    "assistantDate",
    "assistantClosing",
    "assistantSignature",
    "assistantAttachments",
    "assistantMarks",
    "assistantPunch",
    "assistantSummary",
    "assistantBack",
    "assistantNext",
    "assistantApply",
    "confirmDialog",
    "confirmDialogTitle",
    "confirmDialogMessage",
    "confirmCancel",
    "confirmAccept",
    "detailsDialog",
    "detailsForm",
    "cancelDetails",
    "saveDetails",
  ].map((id) => [id, document.querySelector(`#${id}`)]),
);

const originalTitle = document.title;
let state = structuredClone(initialData);
let documents = [];
let activeDocumentId = "";
let historySessionDocumentId = "";
let libraryView = "active";
let applicationView = "library";
let templatesUI;
let templatesOrigin = "library";
let templatesTargetId = "";
let historyDocumentId = "";
let selectedVersionId = "";
let lastMajorChange = null;
let textEditors;
let spellingTools;
let personalWords = [];
let letterheads = [];
let documentExtras;
let addressTools;
let filingTools;
let syncManager;
let accountTools;
let selectedSyncConflict = '';
let libraryDueOnly=false;
let fileImportsInProgress = 0;
let lastProofState = "";
let senderProfiles = [];
let recipients = [];
let snippets = defaultSnippets();
const auth = createAuthClient(firebaseConfig);
const authModeContent = {
  login: {
    title: "Willkommen zurück",
    copy: "Melde dich an und arbeite direkt an deinem letzten Brief weiter oder beginne einen neuen Entwurf.",
    submit: "Anmelden",
    trust: "Deine Entwürfe werden lokal gespeichert und deinem angemeldeten Konto zugeordnet.",
  },
  register: {
    title: "Konto erstellen",
    copy: "Erstelle dein persönliches Konto, damit deine lokalen Briefentwürfe auf diesem Gerät eindeutig zugeordnet bleiben.",
    submit: "Konto erstellen",
    trust: "Deine Entwürfe bleiben lokal und werden ausschließlich deinem neuen Konto zugeordnet.",
  },
};
let currentUserId = "";
let welcomedUserId = "";
let authMode = document.body.classList.contains("auth-register") ? "register" : "login";
let activeStep = "addresses";
let writingToolsVisible = false;
let writingZoomStarted = false;
let assistantStep = 1;
let assistantDraft = null;
let confirmResolver = null;
let detailsDraftSnapshot = null;
let currentPreviewPageCount = 1;
let informationCanvas,informationWidths=new Map();
let renderFrameId = 0;
let reviewFrameId = 0;
let paginatedPreview;
let persistTimerId = 0;
let renderedReviewChecklist = "";
let pdfExporterPromise = null;
let docxExporterPromise = null;
let pdfLibrariesPromise = null;
const senderLineBaseFontPt = 8;
const senderLineMinFontPt = 8;
const a4PageHeightMm = 297;
const previewMinZoom = 0.1;
const previewViewportPaddingPx = 6;
const previewChromeGapPx = 8;
const workflowSteps = [...document.querySelectorAll("[data-step]")];
const workflowPanels = [...document.querySelectorAll("[data-workflow-panel]")];
const dialogTriggers = [...document.querySelectorAll("[data-open-dialog]")];
const dialogCloseButtons = [...document.querySelectorAll("[data-close-dialog]")];
const spacingAdjustButtons = [...document.querySelectorAll("[data-spacing-key][data-spacing-delta]")];
const inlineEditors = [...document.querySelectorAll("[data-inline-field]")];
const layoutChoices = [...document.querySelectorAll("[data-layout-choice]")];
let stageResizeDrag = null;

for(const select of [elements.template,elements.assistantTemplate]){
  select.replaceChildren(...Object.entries(templatePresentation).map(([key,[name]])=>new Option(name,key)));
  select.value='frei';
}
fields.forEach((field) => {
  const element = elements[field];
  element.addEventListener("input", () => {
    if (field === "template") { applyTemplate(element.value); schedulePersist(); scheduleRender(); return; }
    const previousLayoutMode = state.layoutMode;
    if (["bodyFont", "bodyFontSize"].includes(field)) textEditors?.rememberSettings();
    state[field] = checkboxFields.has(field) ? element.checked : element.value;
    if(field==='senderWindowLine')state.senderWindowMode='manual';
    syncAddressFields();
    addressTools?.sync();
    if (field === "bodyText") state.bodyDocument = bodyDocumentFromText(state.bodyText);
    if (["subject", "salutation", "closing", "bodyText"].includes(field)) spellingTools?.schedule();

    if (field === "layoutMode" && verticalSpacingMatchesStandard(previousLayoutMode)) {
      state.verticalSpacing = standardVerticalSpacing(state.layoutMode);
    }

    schedulePersist();
    scheduleRender();
  });
});

workflowSteps.forEach((stepButton) => {
  stepButton.addEventListener("click", () => setActiveStep(stepButton.dataset.step || "addresses"));
});
document.querySelectorAll("[data-go-step]").forEach(button => {
  button.addEventListener("click", () => {
    setActiveStep(button.dataset.goStep);
    if (button.dataset.goStep === "letter") { focusWritingField(state.subject.trim() ? "bodyText" : "subject"); return; }
    const heading = document.querySelector(".workflow-panel.is-active h1");
    document.querySelector(".step-inspector").scrollTop = 0;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  });
});
document.getElementById('fillKnownFields').addEventListener('click',useKnownFieldsInLetter);

document.getElementById("reviewIssues").addEventListener("click", event => {
  const button = event.target.closest("[data-review-key]");
  if (button) editReviewIssue(button.dataset.reviewKey);
});

layoutChoices.forEach((choice) => {
  choice.addEventListener("click", () => selectLayoutMode(choice.dataset.layoutChoice));
  choice.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    selectLayoutMode(state.layoutMode === "formB" ? "formA" : "formB", { focus: true });
  });
});

dialogTriggers.forEach((button) => {
  button.addEventListener("click", async () => {
    if(applicationView==='templates'&&!await templatesUI.mayLeave())return;
    openDialog(button.dataset.openDialog);
    if (button.dataset.focusField) document.getElementById(button.dataset.focusField)?.focus();
  });
});

dialogCloseButtons.forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog")?.close());
});

inlineEditors.forEach((editor) => {
  editor.addEventListener('focus',()=>beginInlineEditing(editor));
  editor.addEventListener("input", () => updateStateFromInlineEditor(editor));
  editor.addEventListener("blur", () => {
    updateStateFromInlineEditor(editor);
    render();
  });
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      editor.blur();
    }
  });
});

document.querySelectorAll("dialog").forEach((dialog) => {
  // Nur schließen, wenn der Klick auch auf dem Hintergrund begonnen hat (keine Textauswahl, die außerhalb endet).
  let pressedOnBackdrop = false;
  const outside = (event) => {
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  dialog.addEventListener("pointerdown", (event) => {
    pressedOnBackdrop = event.target === dialog && outside(event);
  });
  dialog.addEventListener("click", (event) => {
    const fromBackdrop = pressedOnBackdrop;
    pressedOnBackdrop = false;
    if (fromBackdrop && event.target === dialog && outside(event) && !dialog.hasAttribute("data-no-backdrop-close")) {
      dialog.close();
    }
  });
});

elements.savePdf.addEventListener("click", savePdfDocument);
elements.saveWord.addEventListener("click", saveDocxDocument);
elements.openPreview.addEventListener("click", openA4Preview);
elements.printLetter.addEventListener("click", () => openPdfDialog("print"));
elements.resetSpacing.addEventListener("click", resetVerticalSpacing);
elements.distributeSpacing.addEventListener("click", distributeVerticalSpacing);
spacingAdjustButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const key = button.dataset.spacingKey;
    const direction = Number.parseFloat(button.dataset.spacingDelta || "0");
    adjustVerticalSpacing(key, direction * 2);
  });
});
elements.copyText.addEventListener("click", copyLetterText);
elements.shareEmail.addEventListener("click", shareByEmail);
elements.shareWhatsapp.addEventListener("click", shareByWhatsapp);
elements.saveProject.addEventListener("click", saveProjectFile);
elements.loadProject.addEventListener("change", loadProjectFile);
elements.resetLetter.addEventListener("click", resetLetter);
elements.authForm.addEventListener("submit", submitAuthForm);
elements.showLogin.addEventListener("click", () => setAuthMode("login"));
elements.showRegister.addEventListener("click", () => setAuthMode("register"));
elements.logoutButton.addEventListener("click", logout);
elements.setToday.addEventListener("click", setDateToday);
elements.senderProfile.addEventListener("change", applySenderProfile);
elements.saveSenderProfile.addEventListener("click", saveSenderProfile);
elements.deleteSenderProfile.addEventListener("click", deleteSenderProfile);
elements.recipientEntry.addEventListener("change", applyRecipientEntry);
elements.saveRecipientEntry.addEventListener("click", saveRecipientEntry);
elements.deleteRecipientEntry.addEventListener("click", deleteRecipientEntry);
elements.startAssistant.addEventListener("click", beginAssistant);
elements.continueDraft.addEventListener("click", continueDraft);
elements.chooseAssistant.addEventListener("click", beginAssistant);
elements.chooseManual.addEventListener("click", beginManualLetter);
elements.closeAssistant.addEventListener("click", cancelAssistant);
elements.assistantBack.addEventListener("click", () => showAssistantStep(assistantStep - 1));
elements.assistantNext.addEventListener("click", advanceAssistant);
elements.assistantForm.addEventListener("submit", applyAssistantDraft);
elements.assistantTemplate.addEventListener("change", () => {
  prefillAssistantTemplate(elements.assistantTemplate.value);
  updateAssistantTemplateHint();
});
elements.assistantSenderProfile.addEventListener("change", applyAssistantSenderProfile);
elements.assistantRecipientEntry.addEventListener("change", applyAssistantRecipientEntry);
elements.cancelDetails.addEventListener("click", cancelDetailsEditing);
elements.detailsForm.addEventListener("submit", saveDetailsEditing);
elements.confirmCancel.addEventListener("click", () => resolveConfirmation(false));
elements.confirmAccept.addEventListener("click", () => resolveConfirmation(true));
elements.startDialog.addEventListener("cancel", (event) => event.preventDefault());
elements.assistantDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  cancelAssistant();
});
elements.confirmDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  resolveConfirmation(false);
});
elements.detailsDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  cancelDetailsEditing();
});
window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);

window.addEventListener("afterprint", () => {
  document.title = originalTitle;
  elements.status.textContent = "Bereit";
});

window.addEventListener("resize", () => {
  if (currentUserId) updateOverflowWarning();
});
window.addEventListener("pagehide", flushScheduledPersist);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushScheduledPersist();
});

onAuthStateChanged(auth, (user) => enterWorkspace(CLOUD_SYNC_ENABLED ? cloudAuth.currentUser || user || LOCAL_USER : LOCAL_USER));

function enterWorkspace(user) {
  user ||= LOCAL_USER;
  document.body.classList.add("authenticated");
  document.body.classList.remove("auth-pending");
  elements.accountEmail.textContent = user.email;
  elements.logoutButton.hidden = user.uid === "local";
  elements.authMessage.textContent = "";
  if(currentUserId === user.uid) {accountTools?.refresh();return;}
  document.querySelectorAll('dialog[open]').forEach(dialog=>{if(dialog.id!=='accountDialog')dialog.close();});
  if (user) {
    currentUserId = user.uid;
    templatesOrigin='library';templatesTargetId='';
    templatesUI?.reset();
    loadAccountData(user.uid);
    render();
    if (welcomedUserId !== user.uid) {
      welcomedUserId = user.uid;
      showLibrary({reset:true,persistCurrent:false});
    }
    if (!CLOUD_SYNC_ENABLED && user.uid === LOCAL_USER.uid) setTimeout(() => { void rescueAccountWorkspaces(); }, 0);
  } else {
    currentUserId = "";
    welcomedUserId = "";
    state = structuredClone(initialData);
    senderProfiles = [];
    recipients = [];
    snippets = defaultSnippets();
    hydrateForm();
    hydrateCollections();
  }
}

hydrateForm();
hydrateCollections();
textEditors = createTextEditors({
  preview: elements.previewBody, toolbar: document.getElementById("textToolbar"),
  onChange(document, text) { state.bodyDocument = document; state.bodyText = text; elements.bodyText.value = text; schedulePersist(); paginatedPreview?.schedule(); scheduleRender(); spellingTools?.schedule(); },
  onWordClick(position) { setActiveStep("letter"); setInspectorVisible(true); spellingTools?.openWord(position); },
  onSpacing(delta) { adjustVerticalSpacing("bodyClosing", delta); },
  getSettings: () => ({ bodyFont: state.bodyFont, bodyFontSize: state.bodyFontSize }),
  restoreSettings(settings) { state.bodyFont = settings.bodyFont; state.bodyFontSize = settings.bodyFontSize; elements.bodyFont.value = settings.bodyFont; elements.bodyFontSize.value = settings.bodyFontSize; },
});
paginatedPreview=createPaginatedPreview({
  page:elements.letterPage,content:elements.letterContent,body:elements.previewBody,guides:elements.previewPageGuides,textEditors,
  getState:()=>state,loadExporter:loadPdfExporter,
  onReady(count,attachments){
    currentPreviewPageCount=count;fitPreviewPages();updateCheckStatus();
    if(count>1||attachments)elements.status.textContent=`${count} Briefseite${count===1?'':'n'}${attachments?` + ${attachments} Anlagenseite${attachments===1?'':'n'} in der PDF`:''}`;
    else if(/Briefseiten|A4-Seiten|Vorschau wird/.test(elements.status.textContent))elements.status.textContent='Automatisch gespeichert';
    elements.status.classList.remove('warning');
  },
  onError(){elements.status.textContent='Seitenvorschau noch nicht möglich. Bitte die Briefangaben prüfen.';},
});
spellingTools = createSpellingTools({
  editor: textEditors, getDocumentId: () => activeDocumentId,
  getFields: () => [["subject", "Betreff"], ["salutation", "Anrede"], ["closing", "Grußformel"]].map(([id, label]) => ({ id, label, element: elements[id] })),
  onPersonalWordsChange(words) { personalWords = words; saveCollection(PERSONAL_WORDS_KEY, personalWords); },
});
document.getElementById("checkSpelling").addEventListener("click", () => {
  setInspectorVisible(true);
  document.getElementById("spellingPanel").scrollIntoView({ block: "nearest" });
});
[elements.subject, elements.salutation, elements.closing].forEach(element => { element.spellcheck = false; });
syncTextEditing();
documentExtras = createDocumentExtras({
  getState: () => state, getDocumentId: () => activeDocumentId, store:assetStore,
  loadPdfLibraries, confirm:requestConfirmation, saveBlob:downloadBlob,
  getTemplates: () => letterheads,
  async setTemplates(templates) { letterheads=templates; saveCollection(LETTERHEADS_KEY,letterheads); await pruneDocumentAssets(); },
  commit(patch,label) { if(label)prepareMajorChange(label); Object.assign(state,patch); hydrateForm(); persist(); render(); },
  setStatus: message => { elements.status.textContent=message; },
});
documentExtras.sync();
templatesUI=createTemplatesPage({
  getScope:()=>assetStore.scope(),store:assetStore,confirm:requestConfirmation,
  getTarget:templatesTarget,
  getData:()=>({templates,presentation:templatePresentation,categories:templateCategories,guidance:templateGuidance,reviewDate:templateReviewDate,snippets,heads:letterheads,suggestions:[...(contextualSnippets[state.template]||[]),...contextualSnippets.default]}),
  onUse:useTemplate,onBack(){if(templatesTarget()){setApplicationView('editor');setActiveStep(activeStep);}else showLibrary();},
  saveSnippets:next=>saveTemplateCollection('snippet',next),saveHeads:next=>saveTemplateCollection('letterhead',next),
  inspectImage:(bytes,name)=>documentExtras.inspect(bytes,name),
  async openSource(url){if(globalThis.desktopBridge){if(!await desktopBridge.openExternal(url))throw new Error('Die Quelle konnte nicht geöffnet werden.');}else window.open(url,'_blank','noopener,noreferrer');},
});
document.getElementById('manageLetterheads').addEventListener('click',()=>showTemplates('letterheads'));
document.getElementById('saveCurrentLetterhead').addEventListener('click',()=>showTemplates('letterheads',state.letterhead));
addressTools=createAddressTools({getState:()=>state,getDocumentId:()=>activeDocumentId,getSenders:()=>senderProfiles,getRecipients:()=>recipients,fillSelect:hydrateSelect,
  commit(patch,label){if(label)prepareMajorChange(label);Object.assign(state,patch);syncAddressFields();hydrateForm();persist();render();},
  useSender(id){elements.senderProfile.value=id;applySenderProfile();},
  useRecipient(id){elements.recipientEntry.value=id;applyRecipientEntry();},
  goToWriting(){setActiveStep('letter');focusWritingField('subject');},
});
filingTools=createFilingTools({getDocuments:()=>documents,getActiveDocumentId:()=>activeDocumentId,beforeOpen:persist,onFiltersChanged:renderDocumentLibrary,
  onResetFilters:()=>{libraryDueOnly=false;if(libraryView==='reminders')document.getElementById('librarySort').value='reminder';},
  onOpenReminders(dueOnly){persist();libraryView='reminders';filingTools.resetFilters();libraryDueOnly=dueOnly;showLibrary();},
  async save(item,filing){
    const previous=structuredClone(item.filing),previousTime=item.filingUpdatedAt;
    setDocumentFiling(item,filing);
    try{saveDocumentLibrary();await appStorage.flush();}
    catch(error){
      item.filing=previous;if(previousTime)item.filingUpdatedAt=previousTime;else delete item.filingUpdatedAt;
      try{saveDocumentLibrary();}catch{}
      throw new Error('Die Ablage konnte nicht gespeichert werden. Bitte den Speicherplatz und die Zugriffsrechte prüfen.');
    }
    renderDocumentLibrary();
  },
  setStatus:message=>{elements.status.textContent=message;},
});
addressTools.sync();filingTools.refresh();
if (CLOUD_SYNC_ENABLED) {
syncManager = createSyncManager({
  config: cloudConfiguration, auth: cloudAuth, storage: appStorage, getScope: () => currentUserId,
  getEntities: syncEntities, applyEntity: applySyncedEntity, copyConflict: copySyncedConflict, chooseConflict: chooseSyncedConflict,
  getAsset: (id,owner)=>assetStore.get(id,owner), putAsset:(bytes,owner)=>assetStore.put(bytes,owner),
  inspectAsset:(bytes,name)=>documentExtras.inspect(bytes,name), beforeSync:prepareForCloudSync,
  onChange:()=>accountTools?.refresh(),
});
accountTools = createAccountUI({auth:cloudAuth,manager:syncManager,getDocuments:()=>documents,getScope:()=>currentUserId,
  beforeAccountChange:async()=>{await globalThis.studioFlush();await syncManager.pauseForAccountChange();},
  goLocal:logout,copyWorkspace:copyWorkspaceToScope,confirm:requestConfirmation,onConflict:openSyncConflict,refreshWorkspace:()=>{hydrateCollections();render();syncManager.observe();},
});
cloudAuth.subscribe(user=>{enterWorkspace(user||LOCAL_USER);accountTools.refresh();});
syncManager.setAccount(cloudAuth.currentUser?.uid);
window.addEventListener('online',()=>{if(syncManager.settings.enabled)void syncManager.syncNow();});
for(const [id,choice] of [['syncKeepLocal','local'],['syncKeepOther','other'],['syncKeepBoth','both']])document.getElementById(id).addEventListener('click',async()=>{
  try{await syncManager.resolve(selectedSyncConflict,choice);document.getElementById('syncConflictDialog').close();accountTools.refresh();}
  catch(error){elements.status.textContent=error.code?.startsWith('sync/')?syncErrorMessage(error):error.message||'Die Fassung konnte nicht übernommen werden.';}
});
}
globalThis.studioTextUndo = () => textEditors.undoFromMenu();
globalThis.studioTextRedo = () => textEditors.redoFromMenu();
setupSpacingKeyboardShortcuts();
setupStageResizer();
setAuthMode(authMode);
setActiveStep(activeStep,{openEditor:false});
setApplicationView("library");
updateConnectionStatus();
markAuthenticationReady();

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === "register";
  const content = authModeContent[mode];
  document.body.classList.toggle("auth-register", isRegister);
  elements.showLogin.classList.toggle("active", !isRegister);
  elements.showRegister.classList.toggle("active", isRegister);
  elements.showLogin.setAttribute("aria-pressed", String(!isRegister));
  elements.showRegister.setAttribute("aria-pressed", String(isRegister));
  elements.authTitle.textContent = content.title;
  elements.authCardCopy.textContent = content.copy;
  elements.authSubmitButton.textContent = content.submit;
  elements.authTrust.textContent = content.trust;
  elements.authPassword.autocomplete = isRegister ? "new-password" : "current-password";
  elements.authPasswordConfirm.required = isRegister;
  elements.authMessage.textContent = "";
}

function markAuthenticationReady() {
  document.documentElement.dataset.authReady = "true";
  elements.authSubmitButton.disabled = false;
  elements.authSubmitButton.removeAttribute("aria-busy");
  elements.authMessage.textContent = "";
}

function setApplicationView(view) {
  applicationView=['editor','templates'].includes(view)?view:'library';
  const editor=applicationView==='editor',catalog=applicationView==='templates';
  document.querySelector('.workspace').dataset.appView=applicationView;
  document.getElementById('libraryPage').hidden=applicationView!=='library';
  document.getElementById('templatesPage').hidden=!catalog;
  document.querySelector('.document-toolbar').hidden=!editor;
  document.querySelector('.studio-stage').hidden=!editor;
  // Im Editor ist keine Hauptseite aktiv; die Navigation dient dann nur als Rückweg.
  document.getElementById('openLibrary').toggleAttribute('aria-current',applicationView==='library');
  document.getElementById('openTemplates').toggleAttribute('aria-current',catalog);
  if(!editor)document.getElementById(catalog?'openTemplates':'openLibrary').setAttribute('aria-current','page');
  if(editor&&currentUserId)updateOverflowWarning();
}

async function showTemplates(tab='letters',headDraft=null) {
  if(applicationView!=='templates'){persist();templatesOrigin=applicationView;templatesTargetId=applicationView==='editor'?activeDocumentId:'';}
  if(!await templatesUI.open(tab,headDraft))return;
  setApplicationView('templates');
  document.getElementById('templatesPage').scrollTop=0;
}

function templatesTarget(){return templatesOrigin==='editor'?documents.find(item=>item.id===templatesTargetId&&!item.deletedAt):null;}

async function useTemplate(kind,value,newDocument,templateValues={}) {
  const target=templatesTarget();
  if(!newDocument&&!target)throw new Error('Bitte zuerst einen Brief öffnen.');
  if(kind==='letter'&&!newDocument&&hasMeaningfulDraft(target.letter)){
    if(!await requestConfirmation({title:'Brieftext ersetzen?',message:'Der Text in „'+target.title+'“ wird durch die ausgewählte Vorlage ersetzt. Anschriften und Ablage bleiben erhalten; der bisherige Text wird als frühere Fassung gesichert.',acceptLabel:'Brieftext ersetzen'}))return false;
  }
  if(kind==='letterhead')letterheadLayout(normalizeLetterhead({...value.letterhead,enabled:true}),newDocument?initialData.layoutMode:target.letter.layoutMode);
  if(newDocument){replaceWithBlankLetter();const current=documents.find(item=>item.id===activeDocumentId);current.title=(kind==='letter'?templatePresentation[value][0]:kind==='snippet'?value.name||'Brief aus Textbaustein':value.name?'Brief mit '+value.name:'Brief mit eigenem Briefkopf').slice(0,120);updateDocumentTitle();}
  else if(activeDocumentId!==target.id){persist();activateLibraryDocument(target,{openEditor:false});}
  const filledChanges=kind==='letter'?applyTemplate(value,templateValues):[];
  if(newDocument)for(const change of filledChanges)state[change.sourceField]=change.value;
  if(kind==='snippet')appendBodyText(value.text);
  if(kind==='letterhead'){prepareMajorChange('Vor dem Übernehmen eines Briefkopfs');state.letterhead=normalizeLetterhead({...value.letterhead,enabled:true});documentExtras.reset();}
  hydrateForm();persist();render();setActiveStep('letter');
  if(kind==='letterhead'){setInspectorVisible(true);document.getElementById('letterheadOptions').open=true;}
  else focusWritingField(kind==='snippet'?'bodyText':'subject');
  elements.status.textContent=kind==='letter'?(filledChanges.length?'Briefvorlage übernommen – vorhandene Nummern eingesetzt':'Briefvorlage übernommen'):kind==='snippet'?'Textbaustein angehängt':'Briefkopf übernommen';return true;
}

async function saveTemplateCollection(kind,next) {
  const key=kind==='snippet'?SNIPPETS_KEY:LETTERHEADS_KEY,previous=kind==='snippet'?snippets:letterheads;
  if(kind==='letterhead')next=normalizeLetterheads(next);
  try{appStorage.setItem(accountStorageKey(key,currentUserId),JSON.stringify(next));await appStorage.flush();if(kind==='snippet')snippets=next;else letterheads=next;syncManager?.observe();documentExtras?.sync();}
  catch(error){try{appStorage.setItem(accountStorageKey(key,currentUserId),JSON.stringify(previous));}catch{}throw error;}
}

function showLibrary({reset=false,persistCurrent=true}={}) {
  if(persistCurrent&&currentUserId)persist();
  if(reset){libraryView='active';libraryDueOnly=false;filingTools?.resetFilters();}
  setApplicationView('library');
  renderDocumentLibrary();
}

function setActiveStep(step,{openEditor=true}={}) {
  const previousStep = activeStep;
  if(openEditor)setApplicationView("editor");
  activeStep = ["addresses", "letter", "export"].includes(step) ? step : "addresses";
  document.querySelector(".workspace")?.setAttribute("data-active-step", activeStep);
  document.getElementById("writingTools").hidden = activeStep !== "letter";
  document.getElementById("writingStepNavigation").hidden = activeStep !== "letter";
  document.getElementById("writingProofing").hidden = activeStep !== "letter";
  document.querySelector(".preview-title strong").textContent = activeStep === "letter" ? "Dein Brief" : "Briefvorschau";
  textEditors?.setEditable(activeStep === "letter");
  for (const editor of inlineEditors) {
    const editable = editor.dataset.inlineField === "recipient" ? activeStep === "addresses" : activeStep === "letter";
    editor.setAttribute("contenteditable", editable ? "plaintext-only" : "false");
    editor.setAttribute("aria-readonly", String(!editable));
  }
  if(openEditor)setInspectorVisible(activeStep === "letter" ? writingToolsVisible : true);

  workflowSteps.forEach((stepButton) => {
    const isActive = stepButton.dataset.step === activeStep;
    stepButton.classList.toggle("active", isActive);
    stepButton.setAttribute("aria-pressed", String(isActive));
    if (isActive) stepButton.setAttribute("aria-current", "step");
    else stepButton.removeAttribute("aria-current");
  });

  workflowPanels.forEach((panel) => {
    panel.hidden = panel.dataset.workflowPanel !== activeStep;
    panel.classList.toggle("is-active", panel.dataset.workflowPanel === activeStep);
  });

  if (activeStep === "letter" && openEditor) {
    if (!writingZoomStarted) {
      writingZoomStarted = true;
      if (Number(document.getElementById("previewZoom").value) < 1) document.getElementById("previewZoom").value = "1";
      updatePreviewZoomControls();
    }
    if (previousStep !== "letter") focusWritingField(state.subject.trim() ? "bodyText" : "subject");
  }

  if (currentUserId) updateOverflowWarning();
}

function setInspectorVisible(visible) {
  if (activeStep === "letter") writingToolsVisible = visible;
  document.body.classList.toggle("inspector-hidden", !visible);
  const button = document.getElementById("toggleInspector");
  // Ein Begriff für alle Schritte: die rechte Seitenleiste wird ein- oder ausgeblendet.
  const label = visible ? "Seitenleiste ausblenden" : "Seitenleiste einblenden";
  button.setAttribute("aria-pressed", String(visible));
  button.setAttribute("aria-label", label);
  button.title = activeStep === "letter" ? "Anlagen und Briefgestaltung" : activeStep === "export" ? "Prüfen und Ausgabe" : "Empfänger, Absender und Briefangaben";
  const text = document.createElement("span");
  text.className = "toggle-inspector-label";
  text.textContent = label;
  button.replaceChildren(text);
}

function focusWritingField(field) {
  if (field === "bodyText" || field === "bodyEditorField") { textEditors?.focus(); return; }
  const target = document.querySelector(`[data-inline-field="${field}"]`);
  if (!target) return;
  target.focus({ preventScroll: true });
  // Nur scrollen, wenn das Feld nicht schon sichtbar ist; so bleibt der Briefkopf unter der Leiste sichtbar.
  const area = target.closest(".preview-area"), box = target.getBoundingClientRect();
  if (area) {
    const view = area.getBoundingClientRect(), top = view.top + (area.querySelector(".preview-tools")?.offsetHeight || 0);
    if (box.top < top) area.scrollBy({ top: box.top - top - 16 });
    else if (box.bottom > view.bottom) area.scrollBy({ top: Math.min(box.bottom - view.bottom + 24, box.top - top - 16) });
    return;
  }
  target.scrollIntoView({ block: "center", inline: "nearest" });
}

function editReviewIssue(key) {
  let field = {
    recipient: "recipient", senderAddress: !state.senderStreet.trim() ? "senderStreet" : "senderCity",
    senderWindowLine: state.senderWindowMode === "manual" || state.senderWindowLine.trim() ? "senderWindowLine" : "senderAddressName",
    subject: "subject", salutation: "salutation", bodyText: "bodyEditorField",
    closing: "closing", signature: "senderName", date: "date",
    envelope: state.layoutMode === "formA" ? "layoutMode" : "recipient",
  }[key];
  if (key === 'informationBlock')field=['senderContact','customerId','contractId','theirReference','ourReference'].sort((a,b)=>String(state[b]||'').length-String(state[a]||'').length)[0];
  if (key === "placeholders") field = findUnresolvedPlaceholders(state)[0]?.field;
  if(key==='date'&&!fitSingleLine(standardDateLine(),{widthMm:65,maxPt:11,minPt:9,measure:measureInformationText}).fits)field='place';
  if (field === "bodyText") field = "bodyEditorField";
  if (!field) return;
  const detailsFields = ["date", "place", "customerId", "contractId", "theirReference", "ourReference", "attachments"];
  const addressFields = ["recipient", "senderWindowLine", "senderAddressName", "senderStreet", "senderCity", "senderCountry", "senderContact"];
  if (field === "layoutMode") {
    setActiveStep("export");
    document.getElementById("printOptions").open = true;
    document.querySelector('[data-layout-choice="formB"]').focus();
    return;
  }
  setActiveStep(detailsFields.includes(field) || addressFields.includes(field) ? "addresses" : "letter");
  if (detailsFields.includes(field)) openDialog("detailsDialog");
  if (addressFields.includes(field)) document.getElementById(field === "recipient" ? "addressRecipientTab" : "addressSenderTab").click();
  if (field === "senderWindowLine") document.getElementById("senderWindowOptions").open = true;
  if (["senderCountry", "senderContact"].includes(field)) document.getElementById("senderAdditionalOptions").open = true;
  if (activeStep === "letter") focusWritingField(field);
  else document.getElementById(field)?.focus();
}

function setupStageResizer() {
  applyInspectorWidth(loadInspectorWidth(), { persist: false });

  elements.stageResizer.addEventListener("pointerdown", startStageResize);
  elements.stageResizer.addEventListener("dblclick", () => {
    applyInspectorWidth(inspectorWidthLimits.default, { persist: true });
    elements.status.textContent = "Arbeitsleiste auf Standardbreite gesetzt";
  });
  elements.stageResizer.addEventListener("keydown", resizeStageWithKeyboard);
}

function startStageResize(event) {
  if (event.button !== 0) return;

  const currentWidth = currentInspectorWidth();
  stageResizeDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startWidth: currentWidth,
  };
  elements.stageResizer.setPointerCapture?.(event.pointerId);
  elements.stageResizer.classList.add("dragging");
  window.addEventListener("pointermove", dragStageResize);
  window.addEventListener("pointerup", stopStageResize);
  window.addEventListener("pointercancel", stopStageResize);
}

function dragStageResize(event) {
  if (!stageResizeDrag || event.pointerId !== stageResizeDrag.pointerId) return;

  const nextWidth = stageResizeDrag.startWidth + stageResizeDrag.startX - event.clientX;
  applyInspectorWidth(nextWidth, { persist: false });
}

function stopStageResize(event) {
  if (!stageResizeDrag || event.pointerId !== stageResizeDrag.pointerId) return;

  elements.stageResizer.releasePointerCapture?.(event.pointerId);
  elements.stageResizer.classList.remove("dragging");
  window.removeEventListener("pointermove", dragStageResize);
  window.removeEventListener("pointerup", stopStageResize);
  window.removeEventListener("pointercancel", stopStageResize);
  stageResizeDrag = null;
  saveInspectorWidth(currentInspectorWidth());
  elements.status.textContent = "Arbeitsleistenbreite gespeichert";
}

function resizeStageWithKeyboard(event) {
  const currentWidth = currentInspectorWidth();
  const step = event.shiftKey ? 32 : 16;
  const shortcuts = {
    ArrowLeft: currentWidth + step,
    ArrowRight: currentWidth - step,
    Home: inspectorWidthLimits.min,
    End: inspectorWidthLimits.max,
  };

  if (!(event.key in shortcuts)) return;

  event.preventDefault();
  applyInspectorWidth(shortcuts[event.key], { persist: true });
  elements.status.textContent = "Arbeitsleistenbreite gespeichert";
}

function loadInspectorWidth() {
  try {
    return Number.parseFloat(appStorage.getItem(INSPECTOR_WIDTH_KEY) || "");
  } catch {
    return inspectorWidthLimits.default;
  }
}

function saveInspectorWidth(width) {
  try {
    appStorage.setItem(INSPECTOR_WIDTH_KEY, String(Math.round(constrainInspectorWidth(width))));
  } catch {
    elements.status.textContent = "Breite konnte nicht gespeichert werden";
  }
}

function currentInspectorWidth() {
  const measuredWidth = elements.letterForm.getBoundingClientRect().width;
  return Number.isFinite(measuredWidth) && measuredWidth > 0 ? measuredWidth : inspectorWidthLimits.default;
}

function applyInspectorWidth(width, options = {}) {
  const nextWidth = constrainInspectorWidth(width);
  document.documentElement.style.setProperty("--inspector-width", `${nextWidth}px`);
  elements.stageResizer.setAttribute("aria-valuenow", String(Math.round(nextWidth)));

  if (options.persist) {
    saveInspectorWidth(nextWidth);
  }

  updateOverflowWarning();
}

function constrainInspectorWidth(width) {
  const parsedWidth = Number.isFinite(width) ? width : inspectorWidthLimits.default;
  return clamp(parsedWidth, inspectorWidthLimits.min, inspectorWidthLimits.max);
}

function openDialog(dialogId) {
  const dialog = document.getElementById(dialogId);
  if (!(dialog instanceof HTMLDialogElement) || dialogId==='addressDialog') return;

  if (dialog === elements.detailsDialog) {
    if (dialog.open) return;
    detailsDraftSnapshot = structuredClone(state);
  }

  if (dialog.open) {
    dialog.close();
    return;
  }

  dialog.showModal();
}

function saveDetailsEditing(event) {
  event.preventDefault();
  if (JSON.stringify(detailsDraftSnapshot) !== JSON.stringify(state)) prepareMajorChange("Vor dem Ändern der Briefdetails");
  elements.detailsDialog.close();
  detailsDraftSnapshot = null;
  persist();
  render();
  elements.status.textContent = "Briefdetails gespeichert";
}

function cancelDetailsEditing() {
  if (detailsDraftSnapshot) {
    state = normalizeLetterData(detailsDraftSnapshot);
    hydrateForm();
    render();
  }
  elements.detailsDialog.close();
  detailsDraftSnapshot = null;
  persist();
  elements.status.textContent = "Änderungen an den Briefdetails verworfen";
}

async function submitAuthForm(event) {
  event.preventDefault();
  if (!CLOUD_SYNC_ENABLED) return;
  if (authMode === "register") {
    await registerWithEmail();
    return;
  }
  await loginWithEmail();
}

async function loginWithEmail() {
  await runAuthAction(async () => {
    await globalThis.studioFlush();await syncManager.pauseForAccountChange();
    await cloudAuth.signIn(elements.authEmail.value.trim(), elements.authPassword.value);
    syncManager.setAccount(cloudAuth.currentUser?.uid);
  }, "Anmeldung fehlgeschlagen");
}

async function registerWithEmail() {
  if (elements.authPassword.value !== elements.authPasswordConfirm.value) {
    elements.authMessage.textContent = "Die Passwörter stimmen nicht überein.";
    return;
  }
  await runAuthAction(async () => {
    await globalThis.studioFlush();await syncManager.pauseForAccountChange();
    await cloudAuth.register(elements.authEmail.value.trim(), elements.authPassword.value);
    syncManager.setAccount(cloudAuth.currentUser?.uid);await cloudAuth.sendVerification();
  }, "Registrierung fehlgeschlagen");
}

async function logout() {
  await globalThis.studioFlush();await syncManager?.pauseForAccountChange();
  await cloudAuth?.signOut();syncManager?.setAccount('');
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  await signOut(auth);
}

async function runAuthAction(action, fallbackMessage) {
  elements.authMessage.textContent = "";
  elements.authSubmitButton.disabled = true;
  elements.showLogin.disabled = true;
  elements.showRegister.disabled = true;
  try {
    await action();
    elements.authPassword.value = "";
    elements.authPasswordConfirm.value = "";
  } catch (error) {
    elements.authMessage.textContent = authErrorMessage(error, fallbackMessage);
  } finally {
    elements.authSubmitButton.disabled = false;
    elements.showLogin.disabled = false;
    elements.showRegister.disabled = false;
  }
}

function authErrorMessage(error, fallbackMessage) {
  const code = error?.code || "";
  if (code === "auth/operation-not-allowed") {
    return "E-Mail/Passwort muss in Firebase Authentication aktiviert werden.";
  }
  if (code === "auth/invalid-credential" || code === "auth/user-not-found" || code === "auth/wrong-password") {
    return "E-Mail oder Passwort ist nicht korrekt.";
  }
  if (code === "auth/email-already-in-use") {
    return "Für diese E-Mail existiert bereits ein Konto.";
  }
  if (code === "auth/weak-password") {
    return "Das Passwort muss mindestens 6 Zeichen lang sein.";
  }
  if (code === "auth/invalid-email") {
    return "Bitte eine gültige E-Mail-Adresse eingeben.";
  }
  if (code === "auth/missing-password") {
    return "Bitte gib dein Passwort ein.";
  }
  if (code === "auth/too-many-requests") {
    return "Zu viele Anmeldeversuche. Bitte warte einen Moment und versuche es erneut.";
  }
  if (code === "auth/user-disabled") {
    return "Dieses Benutzerkonto wurde deaktiviert.";
  }
  if (code === "auth/network-request-failed") {
    return "Die Anmeldung konnte den Server nicht erreichen. Bitte prüfe deine Internetverbindung und versuche es erneut.";
  }
  return fallbackMessage;
}

function loadAccountData(userId) {
  documentExtras?.reset();
  historySessionDocumentId = "";
  textEditors?.resetHistory();
  clearRecoveryNotice();
  migrateLegacyStorage(userId);
  state = loadData(userId);
  senderProfiles = loadCollection(SENDER_PROFILES_KEY, [], userId);
  recipients = loadCollection(RECIPIENTS_KEY, [], userId);
  snippets = loadCollection(SNIPPETS_KEY, defaultSnippets(), userId);
  try { personalWords = normalizePersonalWords(JSON.parse(appStorage.getItem(accountStorageKey(PERSONAL_WORDS_KEY, userId)) || "[]")); } catch { personalWords = []; }
  try { letterheads=normalizeLetterheads(JSON.parse(appStorage.getItem(accountStorageKey(LETTERHEADS_KEY,userId))||"[]")); } catch { letterheads=[]; }
  spellingTools?.setPersonalWords(personalWords);
  documents = readLibrary(appStorage.getItem(accountStorageKey(LIBRARY_KEY, userId)));
  activeDocumentId = appStorage.getItem(accountStorageKey(ACTIVE_DOCUMENT_KEY, userId)) || "";
  const active = documents.find(item => item.id === activeDocumentId && !item.deletedAt) || documents.find(item => !item.deletedAt);
  if (active) { activeDocumentId = active.id; state = normalizeLetterData(active.letter); }
  else {
    if (documents.length) state = structuredClone(initialData);
    const document = createDocument(state);
    documents.push(document);
    activeDocumentId = document.id;
    saveDocumentLibrary();
  }
  updateDocumentTitle();
  hydrateForm();
  hydrateCollections();
}

function loadData(userId) {
  try {
    const stored = appStorage.getItem(accountStorageKey(STORAGE_KEY, userId));
    return stored ? normalizeLetterData(JSON.parse(stored)) : structuredClone(initialData);
  } catch {
    return structuredClone(initialData);
  }
}

function loadCollection(key, fallback, userId = currentUserId) {
  try {
    if (!userId) return structuredClone(fallback);
    const stored = appStorage.getItem(accountStorageKey(key, userId));
    const parsed = stored ? JSON.parse(stored) : fallback;
    return normalizeCollection(parsed, fallback);
  } catch {
    return structuredClone(fallback);
  }
}

function saveCollection(key, value) {
  try {
    if (!currentUserId) return;
    appStorage.setItem(accountStorageKey(key, currentUserId), JSON.stringify(value));
    syncManager?.observe();
  } catch {
    elements.status.textContent = "Speichern im Browser nicht möglich";
  }
}

function migrateLegacyStorage(userId) {
  try {
    migrateLegacyAccountStorage(appStorage, userId, {
      markerKey: LEGACY_MIGRATION_KEY,
      legacyKeys: [
        { baseKey: STORAGE_KEY, aliases: ["din-brief-studio.v1"] },
        { baseKey: SENDER_PROFILES_KEY },
        { baseKey: RECIPIENTS_KEY },
        { baseKey: SNIPPETS_KEY },
      ],
    });
  } catch {
    // Ohne verfügbaren Browser-Speicher läuft die App weiterhin, nur ohne Migration.
  }
}

function normalizeLetterData(value) {
  const source = stripLegacyExampleContent(isObjectRecord(value) ? value : {});
  const normalized = structuredClone(initialData);

  fields.forEach((field) => {
    if (!(field in source)) return;

    if (checkboxFields.has(field)) {
      normalized[field] = source[field] === "false" ? false : Boolean(source[field]);
      return;
    }

    normalized[field] = source[field] == null ? "" : String(source[field]);
  });

  normalized.layoutMode = normalized.layoutMode === "formA" ? "formA" : "formB";
  normalized.template = templates[normalized.template] ? normalized.template : "frei";
  normalized.verticalSpacing = normalizeVerticalSpacing(source.verticalSpacing, normalized.layoutMode);
  const typography = normalizeTypography(source);
  normalized.bodyFont = typography.font;
  normalized.bodyFontSize = typography.fontSizePt;
  normalized.bodyDocument = normalizeBodyDocument(source.bodyDocument, normalized.bodyText);
  Object.assign(normalized,normalizeDocumentExtras(source));
  Object.assign(normalized,normalizeAddressFields({...source,senderName:normalized.senderName,senderStreet:normalized.senderStreet,senderCity:normalized.senderCity,senderWindowLine:normalized.senderWindowLine}));
  if (!isValidIsoDate(normalized.date)) {
    normalized.date = "";
  }

  return normalized;
}

function normalizeCollection(value, fallback) {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value
    .filter(isObjectRecord)
    .map((item) =>
      Object.fromEntries(Object.entries(item).map(([key, itemValue]) => [key, itemValue == null ? "" : String(itemValue)])),
    )
    .filter((item) => item.id && item.name);
}

function hydrateForm() {
  fields.forEach((field) => {
    const element = elements[field];
    if (checkboxFields.has(field)) {
      element.checked = Boolean(state[field]);
    } else {
      element.value = state[field] || "";
    }
  });
  syncTextEditing();
}

function syncTextEditing() {
  state.bodyDocument = normalizeBodyDocument(state.bodyDocument, state.bodyText);
  textEditors?.setDocument(state.bodyDocument, state.bodyText);
  const typography = normalizeTypography(state);
  elements.letterPage.style.setProperty("--brief-font-family", `"${typography.family}"`);
  elements.letterPage.style.setProperty("--brief-font-size", `${typography.fontSizePt}pt`);
  elements.letterPage.style.setProperty("--brief-line-height", String(typography.lineHeightFactor));
  const proofState = [activeDocumentId, state.subject, state.salutation, state.bodyText, state.closing].join("\u0000");
  if (proofState !== lastProofState) { lastProofState = proofState; spellingTools?.schedule(); }
}

function hydrateCollections() {
  hydrateSelect(elements.senderProfile, senderProfiles, "Gespeicherten Absender auswählen");
  hydrateSelect(elements.recipientEntry, recipients, "Empfänger auswählen");
  hydrateSelect(elements.snippetSelect, snippets, "Textbaustein auswählen");
  addressTools?.refreshBook();
}

function hydrateSelect(select, items, placeholder) {
  const selected=select.value;
  select.innerHTML = "";
  const emptyOption = document.createElement("option");
  emptyOption.value = "";
  emptyOption.textContent = placeholder;
  select.appendChild(emptyOption);

  [...items]
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .forEach((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      const duplicates=items.filter(entry=>entry.name===item.name).length>1;
      option.textContent = duplicates?`${item.name} · ${String(item.senderStreet||item.recipient||item.id).split('\n')[0]}`:item.name;
      select.appendChild(option);
    });
  if(items.some(item=>item.id===selected))select.value=selected;
}

function applyTemplate(templateKey,values=state) {
  const template = templates[templateKey];
  if (!template) return;
  if(applicationView==='library'){replaceWithBlankLetter();setActiveStep('letter');}
  prepareMajorChange("Vor dem Vorlagenwechsel");
  state.template = templateKey;
  const filled=fillTemplateFields(template,values);
  Object.assign(state,filled.letter);
  ["subject", "salutation", "bodyText", "closing"].forEach((field) => {
    elements[field].value = state[field];
  });
  return filled.changes;
}

function selectLayoutMode(layoutMode, options = {}) {
  if (!previewLayouts[layoutMode]) return;
  const previousLayoutMode = state.layoutMode;
  state.layoutMode = layoutMode;
  elements.layoutMode.value = layoutMode;
  if (verticalSpacingMatchesStandard(previousLayoutMode)) {
    state.verticalSpacing = standardVerticalSpacing(layoutMode);
  }
  persist();
  render();
  if (options.focus) {
    document.querySelector(`[data-layout-choice="${layoutMode}"]`)?.focus();
  }
}

function updateLayoutChoices() {
  layoutChoices.forEach((choice) => {
    const selected = choice.dataset.layoutChoice === state.layoutMode;
    choice.classList.toggle("selected", selected);
    choice.setAttribute("aria-checked", String(selected));
  });
}

function updateStateFromInlineEditor(editor) {
  const field = editor.dataset.inlineField;
  if (!field || !(field in state)) return;
  const value = inlineEditorText(editor);
  editor.dataset.empty = String(!value);
  state[field] = value;
  syncAddressFields();addressTools?.sync();
  if (elements[field]) elements[field].value = value;
  schedulePersist();
  scheduleReview();
  updateOverflowWarning();
}

function inlineEditorText(editor) {
  return String(editor.classList.contains('paginated-inline') ? editor.textContent : editor.innerText || editor.textContent || "")
    .replaceAll("\u00a0", " ")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
}

function schedulePersist() {
  window.clearTimeout(persistTimerId);
  persistTimerId = window.setTimeout(() => {
    persistTimerId = 0;
    persist();
  }, AUTOSAVE_DELAY_MS);
}

function flushScheduledPersist() {
  if (!persistTimerId) return;
  window.clearTimeout(persistTimerId);
  persistTimerId = 0;
  persist();
}

function scheduleRender() {
  if (renderFrameId) return;
  renderFrameId = window.requestAnimationFrame(() => {
    renderFrameId = 0;
    render();
  });
}

function scheduleReview() {
  if (reviewFrameId) return;
  reviewFrameId = window.requestAnimationFrame(() => {
    reviewFrameId = 0;
    updateCheckStatus();
  });
}

function persist() {
  syncAddressFields();
  state.bodyDocument = normalizeBodyDocument(state.bodyDocument, state.bodyText);
  if (persistTimerId) {
    window.clearTimeout(persistTimerId);
    persistTimerId = 0;
  }
  if (detailsDraftSnapshot && elements.detailsDialog.open) {
    elements.status.textContent = "Ungespeicherte Briefdetails";
    return;
  }
  const cleanState = Object.fromEntries(Object.entries(state).filter(([key]) => key !== "signatureData"));
  try {
    if (!currentUserId) return;
    appStorage.setItem(accountStorageKey(STORAGE_KEY, currentUserId), JSON.stringify(cleanState));
    const active = documents.find(item => item.id === activeDocumentId);
    if (active && !active.deletedAt) {
      updateDocument(active, cleanState, { forceHistory: historySessionDocumentId !== active.id });
      historySessionDocumentId = active.id;
    }
    saveDocumentLibrary();
    elements.status.textContent = globalThis.desktopBridge ? "Wird lokal gespeichert …" : "Lokal gespeichert";
  } catch {
    elements.status.textContent = "Speichern fehlgeschlagen. Bitte unter „Meine Briefe“ alle Daten sichern.";
  }
}

function setTextIfChanged(element, value) {
  const nextValue = String(value ?? "");
  if (element.textContent !== nextValue) element.textContent = nextValue;
}

function setHtmlIfChanged(element, value) {
  const nextValue = String(value ?? "");
  if (element.innerHTML !== nextValue) element.innerHTML = nextValue;
}

function render() {
  syncAddressFields();
  syncTextEditing();
  documentExtras?.sync();
  if(applicationView==='templates')templatesUI?.refresh();
  addressTools?.sync();filingTools?.refresh();
  accountTools?.refresh();
  elements.letterPage.classList.toggle("form-a", state.layoutMode === "formA");
  elements.letterPage.classList.toggle("form-b", state.layoutMode !== "formA");
  elements.letterPage.classList.toggle("marks-on", state.showMarks);
  elements.letterPage.classList.toggle("punch-on", state.showPunch);
  const addressLayout = FORM_LAYOUTS[state.layoutMode] || FORM_LAYOUTS.formB;
  elements.previewDateLine.style.top=`${addressLayout.dateTopMm}mm`;
  elements.previewInfoBlock.style.top=`${addressLayout.infoTopMm}mm`;
  for (const [name, value] of Object.entries({
    "address-window-top":addressLayout.addressWindowTopMm,
    "sender-line-left":addressLayout.senderLeftMm,
    "sender-line-width":addressLayout.senderWidthMm,
    "sender-line-top":addressLayout.senderTopMm,
    "sender-line-height":addressLayout.senderHeightMm,
    "fold-one-top":addressLayout.foldMarksMm[0],
    "fold-two-top":addressLayout.foldMarksMm[1],
  })) elements.letterPage.style.setProperty(`--${name}`, `${value}mm`);
  applyVerticalSpacingToPreview();
  updateSpacingControls();
  updateLayoutChoices();

  setTextIfChanged(elements.previewSenderLine, senderWindowLine());
  elements.previewSenderLine.title = elements.previewSenderLine.textContent;
  fitSenderLine();
  const recipientFit=fitAddressBlock(state.recipient,{measure:measureInformationText});
  elements.previewRecipient.style.fontSize=`${recipientFit.fontSizePt}pt`;
  elements.previewRecipient.style.lineHeight=`${recipientFit.lineHeightMm}mm`;
  setHtmlIfChanged(elements.previewRecipient, linesToHtml(recipientFit.lines.join("\n")));
  const hasInformationBlock = hasInformationBlockData();
  const dateLine = standardDateLine();
  const dateFit=fitSingleLine(dateLine,{widthMm:65,maxPt:11,minPt:9,measure:measureInformationText});
  elements.previewDateLine.style.fontSize=`${dateFit.fontSizePt}pt`;
  setTextIfChanged(elements.previewDateLine, dateLine);
  elements.previewDateLine.hidden = !dateLine;
  setHtmlIfChanged(elements.previewInfoBlock, hasInformationBlock ? informationBlockToHtml() : "");
  elements.previewInfoBlock.hidden = !hasInformationBlock;
  setTextIfChanged(elements.previewSubject, state.subject);
  setTextIfChanged(elements.previewSalutation, state.salutation);
  setTextIfChanged(elements.previewClosing, state.closing);
  setTextIfChanged(elements.previewSignature, state.senderName);
  setHtmlIfChanged(elements.previewAttachments, attachmentsToHtml());
  for (const editor of inlineEditors) editor.dataset.empty = String(!String(state[editor.dataset.inlineField] || "").trim());
  updateCheckStatus();
  updatePlausibilityHints();
  updateOverflowWarning();
}

async function useKnownFieldsInLetter(){
  const result=fillTemplateFields(state),documentId=activeDocumentId,fingerprint=JSON.stringify(state);
  if(!result.changes.length)return;
  const items=[...new Map(result.changes.map(change=>[change.sourceField,change.label+': '+change.value])).values()];
  if(!await requestConfirmation({title:'Vorhandene Nummern einsetzen?',message:items.join('\n')+'\n\nDiese Angaben ersetzen die passenden Platzhalter im Betreff und Text. Andere Stellen bleiben erhalten. Der bisherige Stand wird als frühere Fassung gesichert.',acceptLabel:'Angaben einsetzen'}))return;
  if(activeDocumentId!==documentId||JSON.stringify(state)!==fingerprint){elements.status.textContent='Der Brief hat sich geändert. Bitte die Angaben erneut prüfen.';return;}
  prepareMajorChange('Vor dem Einsetzen vorhandener Nummern');Object.assign(state,result.letter);hydrateForm();persist();render();
  elements.status.textContent='Vorhandene Nummern eingesetzt';
}

function updateCheckStatus() {
  const checks = buildReviewChecks();
  const knownFields=findKnownTemplateFields(state);
  document.getElementById('knownTemplateFields').hidden=!knownFields.length;
  document.getElementById('fillKnownFields').textContent=`Vorhandene Nummern einsetzen (${knownFields.length} Stelle${knownFields.length===1?'':'n'})`;
  const issues = checks.filter(check => check.status !== "good" && !(check.key === "envelope" && !state.recipient.trim()));
  const warningCount = issues.filter((check) => check.status === "warn").length;
  const errorCount = issues.filter((check) => check.status === "bad").length;
  const scoreStatus = errorCount > 0 ? "bad" : warningCount > 0 ? "warn" : "good";
  const envelopeCheck = checks.find((check) => check.key === "envelope");

  const openCount = errorCount + warningCount;
  setTextIfChanged(elements.reviewScore, openCount ? `${openCount} ${openCount === 1 ? "Punkt" : "Punkte"} offen` : "Bereit zur Ausgabe");
  elements.reviewScore.className = `review-score ${scoreStatus}`;
  elements.reviewScore.closest(".finish-status")?.setAttribute("data-state", scoreStatus);
  // Fortschrittsanzeige: Ein Schritt gilt als erledigt, wenn er Inhalt hat und nichts Blockierendes offen ist.
  const blocking = new Set(issues.filter(check => check.status === "bad").map(check => check.key));
  const stepComplete = {
    addresses: Boolean(state.recipient.trim() && (state.senderName || "").trim()) && !["recipient", "senderAddress", "senderWindowLine", "envelope", "informationBlock", "date"].some(key => blocking.has(key)),
    letter: Boolean((state.bodyText || "").trim() && state.subject.trim()) && !["subject", "salutation", "bodyText", "closing", "signature", "placeholders"].some(key => blocking.has(key)),
    export: false,
  };
  for (const stepButton of workflowSteps) stepButton.classList.toggle("is-complete", Boolean(stepComplete[stepButton.dataset.step]));
  setTextIfChanged(
    elements.reviewSummary,
    errorCount > 0
      ? `${errorCount} ${errorCount === 1 ? "Punkt" : "Punkte"} vor der Ausgabe klären${warningCount ? `, ${warningCount} ${warningCount === 1 ? "Hinweis" : "Hinweise"} prüfen` : ""}. Über „Bearbeiten“ gelangst du zur passenden Stelle.`
      : warningCount > 0
        ? `${warningCount} Hinweis${warningCount === 1 ? "" : "e"} vor dem Speichern prüfen.`
        : "Dein Brief ist bereit zum Speichern und Drucken.",
  );
  const actionableKeys = new Set(["informationBlock", "recipient", "senderAddress", "senderWindowLine", "subject", "salutation", "bodyText", "closing", "signature", "envelope", "date", "placeholders"]);
  const issueList = document.getElementById("reviewIssues");
  const issueMarkup = [...issues.filter(check => check.status === "bad"), ...issues.filter(check => check.status !== "bad")].map(check => `<li class="review-issue ${check.status}"><span>${escapeHtml(check.label)}</span>${actionableKeys.has(check.key) ? `<button type="button" class="ghost-btn" data-review-key="${check.key}" aria-label="Bearbeiten: ${escapeHtml(check.label)}">Bearbeiten</button>` : ""}</li>`).join("");
  if (issueList.innerHTML !== issueMarkup) issueList.innerHTML = issueMarkup;
  issueList.hidden = !issues.length;
  const reviewChecklist = checks
    .map(
      (check) =>
        `<li class="review-check-item ${check.status}"><span class="review-icon">${statusIcon(check.status)}</span><span>${escapeHtml(check.label)}</span></li>`,
    )
    .join("");
  if (renderedReviewChecklist !== reviewChecklist) {
    elements.reviewChecklist.innerHTML = reviewChecklist;
    renderedReviewChecklist = reviewChecklist;
  }
  setTextIfChanged(elements.reviewDetailsLabel, `Alle ${checks.length} Prüfpunkte ansehen`);

  const envelopeLabel = envelopeCheck?.shortLabel || "Anschrift prüfen";
  setCheckItem(elements.previewEnvelopeStatus, envelopeLabel, envelopeCheck?.status || "bad");
  const formName = state.layoutMode === "formA" ? "Form A" : "Form B";
  const envelopeDescription = `${formName}: ${envelopeCheck?.label || "Anschrift wird geprüft"}`;
  elements.previewEnvelopeStatus.title = envelopeDescription;
  elements.previewEnvelopeStatus.setAttribute(
    "aria-label",
    `${envelopeLabel}. ${envelopeDescription}`,
  );

  const exportBlocked = checks.some((check) => check.status === "bad");
  [elements.savePdf, elements.saveWord, elements.printLetter, elements.openPreview].forEach((button) => {
    button.disabled = exportBlocked;
    button.title = exportBlocked ? "Bitte ergänze zuerst die als fehlend markierten Angaben." : "";
  });
}

function updatePlausibilityHints() {
  const missingSenderAddress = !state.senderStreet.trim() || !state.senderCity.trim();
  elements.recipientPlausibility.hidden = !missingSenderAddress;
  const missingSenderFields = [!state.senderStreet.trim() && "Straße und Hausnummer oder Postfach", !state.senderCity.trim() && "Ortszeile"].filter(Boolean);
  elements.recipientPlausibility.textContent = missingSenderAddress ? `Bitte ergänze beim Absender: ${missingSenderFields.join(" sowie ")}.` : "";

  const unresolved = findUnresolvedPlaceholders(state);
  elements.deadlinePlausibility.hidden = unresolved.length === 0;
  elements.deadlinePlausibility.textContent = unresolved.length
    ? `Noch ${unresolved.length} offene${unresolved.length === 1 ? "r" : ""} Platzhalter: ${[...new Set(unresolved.map((item) => item.value))].slice(0, 3).join(", ")}`
    : "";

  const showRegisteredMailHint = registeredMailTemplates.has(state.template);
  const shippingOptions = document.getElementById("shippingOptions");
  shippingOptions.hidden = !showRegisteredMailHint;
  if (!showRegisteredMailHint) shippingOptions.open = false;
  elements.registeredMailHint.hidden = !showRegisteredMailHint;
  elements.registeredMailHint.textContent = showRegisteredMailHint
    ? "Wenn du später einen Zustellnachweis brauchst, kann eine nachweisbare Versandart sinnvoll sein."
    : "";
  document.getElementById("previewNotices").hidden = elements.deadlinePlausibility.hidden;
}

function buildReviewChecks() {
  const hasRecipient = splitLines(state.recipient).length > 0;
  const addressFit = fitAddressBlock(state.recipient,{measure:measureInformationText});
  const informationFit=fitInformationBlock(letterInformationRows(state),state.layoutMode,measureInformationText);
  const recipientDomFits =
    !elements.previewRecipient.clientHeight ||
    (elements.previewRecipient.scrollHeight <= elements.previewRecipient.clientHeight + 1 &&
      elements.previewRecipient.scrollWidth <= elements.previewRecipient.clientWidth + 1);
  const recipientFitsWindow = hasRecipient && addressFit.fits && recipientDomFits;
  const hasSenderWindowLine = Boolean(senderWindowLine().trim());
  const senderFit = fitSingleLine(senderWindowLine(),{measure:measureInformationText});
  const senderDomFits =
    !elements.previewSenderLine.clientWidth || elements.previewSenderLine.scrollWidth <= elements.previewSenderLine.clientWidth + 1;
  const hasSubject = Boolean(state.subject.trim());
  const hasSalutation = Boolean(state.salutation.trim());
  const hasBodyText = bodyBlocks(state.bodyDocument).some(block => block.runs.some(run => run.text.trim()));
  const hasClosing = Boolean(state.closing.trim());
  const hasSignature = Boolean(state.senderName.trim());
  const dateValid = !state.date || isValidIsoDate(state.date);
  const dateLineFits=fitSingleLine(standardDateLine(),{widthMm:65,maxPt:11,minPt:9,measure:measureInformationText}).fits;
  const placeholders = findUnresolvedPlaceholders(state);
  const envelopeStatus =
    !hasRecipient || !recipientFitsWindow
      ? "bad"
      : state.layoutMode !== "formB"
        ? "warn"
        : "good";
  const senderStatus = hasSenderWindowLine && senderFit.fits && senderDomFits ? "good" : "bad";
  const pageCount = currentPreviewPageCount;

  return [
    {key:'informationBlock',status:informationFit.fits?'good':'bad',label:informationFit.fits?'Kontakt und Nummern bleiben gut lesbar':'Kontakt oder Nummern sind zu lang – bitte kürzen'},
    {
      key: "recipient",
      status: hasRecipient ? "good" : "bad",
      label: hasRecipient ? "Empfängeradresse vorhanden" : "Empfängeradresse fehlt",
    },
    {
      key: "senderWindowLine",
      status: senderStatus,
      label:
        senderStatus === "good"
          ? "Absenderzeile passt in die verfügbare Breite"
          : hasSenderWindowLine
            ? "Absenderzeile ist zu lang"
            : "Absenderzeile fehlt",
    },
    {
      key: "senderAddress",
      status: state.senderStreet.trim() && state.senderCity.trim() ? "good" : "warn",
      label: state.senderStreet.trim() && state.senderCity.trim() ? "Absenderadresse vollständig" : "Absenderadresse noch unvollständig",
    },
    {
      key: "subject",
      status: hasSubject ? "good" : "warn",
      label: hasSubject ? "Betreff vorhanden" : "Betreff fehlt",
    },
    {
      key: "salutation",
      status: hasSalutation ? "good" : "warn",
      label: hasSalutation ? "Anrede vorhanden" : "Anrede fehlt",
    },
    {
      key: "bodyText",
      status: hasBodyText ? "good" : "bad",
      label: hasBodyText ? "Brieftext vorhanden" : "Brieftext fehlt",
    },
    {
      key: "closing",
      status: hasClosing ? "good" : "warn",
      label: hasClosing ? "Grußformel vorhanden" : "Grußformel fehlt",
    },
    {
      key: "signature",
      status: hasSignature ? "good" : "warn",
      label: hasSignature ? "Name am Briefende vorhanden" : "Name am Briefende fehlt",
    },
    {
      key: "envelope",
      status: envelopeStatus,
      shortLabel:
        !hasRecipient
          ? "Empfängeradresse fehlt"
          : envelopeStatus === "good"
            ? "Für Fensterumschlag"
            : envelopeStatus === "warn"
              ? "Für Umschlag ohne Fenster"
              : "Empfängeradresse zu lang",
      label:
        !hasRecipient
          ? "Fensterprüfung nicht möglich – Empfängeradresse fehlt"
          : envelopeStatus === "good"
            ? "Fensterumschlag geeignet"
            : envelopeStatus === "warn"
              ? "Form A ist nicht für Fensterumschläge optimiert"
              : addressFit.lines.length>6?"Empfängeranschrift auf höchstens sechs Zeilen kürzen":"Empfängeranschrift ist im Anschriftfeld zu lang",
    },
    {
      key: "date",
      status: !dateValid||!dateLineFits ? "bad" : state.date ? "good" : "warn",
      label: !dateValid ? "Briefdatum ist ungültig" : !dateLineFits?"Ort und Datum sind zu lang – bitte die Ortsangabe kürzen":state.date ? "Briefdatum ist gültig" : "Briefdatum fehlt",
    },
    {
      key: "placeholders",
      status: placeholders.length ? "bad" : "good",
      label: placeholders.length
        ? placeholders.length === 1
          ? "1 offener Platzhalter im Brief"
          : `${placeholders.length} offene Platzhalter im Brief`
        : "Keine offenen Platzhalter",
    },
    {
      key: "pages",
      status: pageCount > 5 ? "warn" : "good",
      label: `${pageCount} A4-Seite${pageCount === 1 ? "" : "n"} – Inhalt wird vollständig umbrochen`,
    },
    {
      key: "marks",
      status: "good",
      label: state.showMarks ? "Faltmarken aktiv" : "Faltmarken deaktiviert",
    },
    {
      key: "punch",
      status: "good",
      label: state.showPunch ? "Lochmarke aktiv" : "Lochmarke deaktiviert",
    },
  ];
}

function setCheckItem(element, text, status) {
  if (!element) return;
  setTextIfChanged(element, text);
  element.classList.toggle("good", status === "good");
  element.classList.toggle("warn", status === "warn");
  element.classList.toggle("bad", status === "bad");
}

function statusIcon(status) {
  if (status === "good") return "✓";
  if (status === "warn") return "⚠";
  return "✕";
}

function setupSpacingKeyboardShortcuts() {
  [
    [elements.subject, "subjectSalutation", false],
    [elements.salutation, "salutationBody", false],
    [elements.bodyText, "bodyClosing", true],
    [elements.closing, "closingSignature", false],
  ].forEach(([element, key, modifierRequired]) => {
    element.addEventListener("keydown", (event) => handleSpacingShortcut(event, key, modifierRequired));
  });
}

function handleSpacingShortcut(event, key, modifierRequired) {
  if (event.key !== "Enter") return;
  const hasCommandModifier = event.ctrlKey || event.metaKey;
  if (modifierRequired !== hasCommandModifier) return;

  event.preventDefault();
  adjustVerticalSpacing(key, event.shiftKey ? -4.2 : 4.2);
}

function adjustVerticalSpacing(key, deltaMm) {
  if (!spacingKeys.includes(key) || !Number.isFinite(deltaMm)) return;
  const currentSpacing = currentVerticalSpacing();
  updateVerticalSpacingValue(key, currentSpacing[key] + deltaMm);
  persist();
  elements.status.textContent = `${spacingLabels[key]} angepasst`;
}

function updateVerticalSpacingValue(key, value) {
  const spacing = currentVerticalSpacing();
  const [min, max] = spacingLimits[key];
  spacing[key] = roundMm(clamp(value, min, max));
  state.verticalSpacing = spacing;
  applyVerticalSpacingToPreview();
  updateSpacingControls();
  updateOverflowWarning();
}

function resetVerticalSpacing() {
  state.verticalSpacing = standardVerticalSpacing(state.layoutMode);
  persist();
  render();
  elements.status.textContent = "DIN-Standardabstände wiederhergestellt";
}

function distributeVerticalSpacing() {
  state.verticalSpacing = standardVerticalSpacing(state.layoutMode);
  applyVerticalSpacingToPreview();
  updateSpacingControls();

  requestAnimationFrame(() => {
    const plannedBottomMm = paginatedPreview?.contentBottomMm?.(state);
    const bottomMm = plannedBottomMm ?? previewContentBottomMm();
    const availableMm = Math.max(0, 277 - bottomMm);
    const extraMm = clamp(availableMm * 0.58, 0, 24);

    if (extraMm <= 0.5) {
      persist();
      render();
      elements.status.textContent = "Keine zusätzliche Fläche zum Verteilen";
      return;
    }

    const weights = {
      dateSubject: 0.8,
      subjectSalutation: 0.8,
      salutationBody: 0.75,
      bodyClosing: 1.15,
      closingSignature: 1.35,
    };
    const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
    const nextSpacing = standardVerticalSpacing(state.layoutMode);

    spacingKeys.forEach((key) => {
      const [min, max] = spacingLimits[key];
      nextSpacing[key] = roundMm(clamp(nextSpacing[key] + (extraMm * weights[key]) / totalWeight, min, max));
    });

    state.verticalSpacing = nextSpacing;
    persist();
    render();
    elements.status.textContent = "Abstände automatisch verteilt";
  });
}

function applyVerticalSpacingToPreview() {
  const spacing = currentVerticalSpacing();
  const layout = previewLayouts[state.layoutMode] || previewLayouts.formB;
  const contentTopMm = roundMm(layout.dateTopMm + 5 + spacing.dateSubject);

  // Die Seitenaufteilung positioniert den Inhalt selbst; hier nur die freie Vorschau verschieben.
  if (!elements.letterPage.classList.contains("paginated-letter")) elements.letterContent.style.top = `${contentTopMm}mm`;
  elements.letterPage.style.setProperty("--gap-subject-salutation", `${spacing.subjectSalutation}mm`);
  elements.letterPage.style.setProperty("--gap-salutation-body", `${spacing.salutationBody}mm`);
  elements.letterPage.style.setProperty("--gap-body-closing", `${spacing.bodyClosing}mm`);
  elements.letterPage.style.setProperty("--gap-closing-signature", `${spacing.closingSignature}mm`);
}

function updateSpacingControls() {
  const spacing = currentVerticalSpacing();
  document.querySelectorAll("[data-spacing-output]").forEach((output) => {
    const key = output.dataset.spacingOutput;
    if (spacingKeys.includes(key)) {
      output.textContent = `${formatMillimeters(spacing[key])} mm`;
    }
  });
}

function previewContentBottomMm() {
  const pageRect = elements.letterPage.getBoundingClientRect();
  const pxPerMm = renderedPagePixelsPerMm();
  const checkedElements = [
    elements.previewAttachments,
    elements.previewSignature,
    elements.previewClosing,
    elements.previewBody,
    elements.previewSubject,
    elements.letterContent,
  ];
  const bottomPx = checkedElements.reduce((bottom, element) => {
    const rect = element.getBoundingClientRect();
    return rect.height > 0 ? Math.max(bottom, rect.bottom - pageRect.top) : bottom;
  }, 0);
  return bottomPx / pxPerMm;
}

function renderedPagePixelsPerMm() {
  const rect = elements.letterPage.getBoundingClientRect();
  return rect.width > 0 ? rect.width / 210 : millimetersToPixels(1) * previewZoom();
}

function currentVerticalSpacing() {
  state.verticalSpacing = normalizeVerticalSpacing(state.verticalSpacing, state.layoutMode);
  return { ...state.verticalSpacing };
}



function verticalSpacingMatchesStandard(layoutMode) {
  const spacing = normalizeVerticalSpacing(state.verticalSpacing, layoutMode);
  const standard = standardVerticalSpacing(layoutMode);
  return spacingKeys.every((key) => Math.abs(spacing[key] - standard[key]) < 0.05);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function roundMm(value) {
  return Math.round(value * 100) / 100;
}

function formatMillimeters(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(".", ",");
}

function measureInformationText(text,size){
  if(!informationCanvas){
    informationCanvas=document.createElement('canvas').getContext('2d');
    document.fonts.load('8pt "Source Sans 3"').then(()=>{informationWidths.clear();scheduleRender();}).catch(()=>{});
  }
  informationCanvas.font=`${size}pt "Source Sans 3"`;informationCanvas.fontKerning='none';
  let width=0;
  for(const char of String(text)){const key=size+':'+char;if(!informationWidths.has(key))informationWidths.set(key,informationCanvas.measureText(char).width*72/96);width+=informationWidths.get(key);}
  return width;
}
function informationBlockToHtml() {
  const fit=fitInformationBlock(letterInformationRows(state),state.layoutMode,measureInformationText);
  elements.previewInfoBlock.style.height=`${fit.heightMm}mm`;
  return fit.lines.map(line=>`<p class="info-line">${escapeHtml(line.text)}</p>`).join('');
}

function informationBlockRows() {
  return [
    ["Kundennummer", state.customerId],
    ["Vertragsnummer", state.contractId],
    ["Ihr Zeichen", state.theirReference],
    ["Unser Zeichen", state.ourReference],
  ].filter(([, value]) => value);
}

function hasInformationBlockData() {
  return senderInformationLines(state).length > 0 || hasReferenceData();
}

function hasReferenceData() {
  return [state.customerId, state.contractId, state.theirReference, state.ourReference].some((value) =>
    String(value || "").trim(),
  );
}

function standardDateLine() {
  return [state.place, formatDate(state.date)].filter(Boolean).join(", ");
}

function attachmentsToHtml() {
  const attachments = splitLines(state.attachments);
  if (!attachments.length) return "";
  return `<p>Anlagen</p>${attachments.map((attachment) => `<p>${escapeHtml(attachment)}</p>`).join("")}`;
}

function fitSenderLine() {
  const element = elements.previewSenderLine;
  element.style.fontSize = `${senderLineBaseFontPt}pt`;
  element.classList.remove("text-overflow");

  if (element.clientWidth <= 0) {
    return;
  }

  if (!element.textContent || element.scrollWidth <= element.clientWidth) {
    return;
  }

  const scale = element.clientWidth / element.scrollWidth;
  const fittedSize = Math.max(senderLineMinFontPt, Math.floor(senderLineBaseFontPt * scale * 10) / 10);
  element.style.fontSize = `${fittedSize}pt`;
  element.classList.toggle("text-overflow", element.scrollWidth > element.clientWidth + 1);
}

function updateOverflowWarning() {
  paginatedPreview?.schedule();
  fitPreviewPages();
}

function previewZoom() {
  const zoom = Number.parseFloat(getComputedStyle(elements.letterPage).zoom || "1") || 1;
  return zoom;
}

function fitPreviewPages() {
  const previewArea = elements.letterPage.closest(".preview-area");
  const previewBar = previewArea?.querySelector(".preview-tools");
  const areaRect = previewArea?.getBoundingClientRect();
  const previewBarHeight = previewBar?.getBoundingClientRect().height || previewBar?.clientHeight || 0;
  const areaWidth = areaRect?.width || previewArea?.clientWidth || window.innerWidth;
  const areaHeight = areaRect?.height || previewArea?.clientHeight || window.innerHeight;
  const viewportRoom = areaRect ? window.innerHeight - areaRect.top - previewViewportPaddingPx : window.innerHeight;
  const usableHeight = viewportRoom > 0 ? Math.min(areaHeight, viewportRoom) : areaHeight;
  const areaStyle = previewArea ? getComputedStyle(previewArea) : null;
  const horizontalPadding = areaStyle ? parseFloat(areaStyle.paddingLeft) + parseFloat(areaStyle.paddingRight) : previewViewportPaddingPx * 2;
  const verticalPadding = areaStyle ? parseFloat(areaStyle.paddingTop) + parseFloat(areaStyle.paddingBottom) : previewChromeGapPx;
  const availableWidth = Math.max(120, (previewArea?.clientWidth || areaWidth) - horizontalPadding);
  const availableHeight = Math.max(120, usableHeight - previewBarHeight - verticalPadding);
  const pageWidth = millimetersToPixels(210);
  const pageHeight = millimetersToPixels(a4PageHeightMm);
  const fittedZoom = Math.min(availableWidth / pageWidth, availableHeight / pageHeight);
  const clampedZoom = Math.floor(Math.max(previewMinZoom, fittedZoom) * 1000) / 1000;
  const selectedZoom = document.getElementById("previewZoom").value;
  elements.letterPage.style.zoom = selectedZoom === "fit" ? clampedZoom.toFixed(3) : selectedZoom === "width" ? Math.max(previewMinZoom, availableWidth / pageWidth).toFixed(3) : selectedZoom;
  // Recheck after the vertical scrollbar appears or disappears.
  if (selectedZoom === "width" && previewArea) {
    const widthZoom = Math.max(previewMinZoom, (previewArea.clientWidth - horizontalPadding) / pageWidth);
    elements.letterPage.style.zoom = (Math.floor(widthZoom * 1000) / 1000).toFixed(3);
  }
  updatePreviewZoomControls();
}

function previewZoomLevels() {
  return [...document.getElementById("previewZoom").options].map(option => Number(option.value)).filter(value => Number.isFinite(value) && value > 0);
}

function updatePreviewZoomControls() {
  const selected = Number(document.getElementById("previewZoom").value);
  const levels = previewZoomLevels(), current = Number.isFinite(selected) && selected > 0 ? selected : previewZoom();
  document.getElementById("previewZoomOut").disabled = current <= levels[0] + 0.001;
  document.getElementById("previewZoomIn").disabled = current >= levels.at(-1) - 0.001;
}

function stepPreviewZoom(direction) {
  const select = document.getElementById("previewZoom");
  const selected = Number(select.value);
  const levels = previewZoomLevels(), current = Number.isFinite(selected) && selected > 0 ? selected : previewZoom();
  const next = direction > 0 ? levels.find(value => value > current + 0.001) : levels.findLast(value => value < current - 0.001);
  if (next === undefined) return;
  select.value = String(next);
  select.dispatchEvent(new Event("change"));
}


function copyLetterText() {
  const text = buildPlainTextLetter();
  (globalThis.desktopBridge ? desktopBridge.copyText(text) : navigator.clipboard.writeText(text))
    .then(() => {
      elements.status.textContent = "Brieftext kopiert";
    })
    .catch(() => {
      elements.status.textContent = "Brieftext konnte nicht kopiert werden";
    });
}

async function shareByEmail() {
  const subject = state.subject || "Brief";
  const body = buildPlainTextLetter();
  const url = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  try {
    if (globalThis.desktopBridge) await desktopBridge.openExternal(url);
    else window.location.href = url;
    elements.status.textContent = "E-Mail-Entwurf geöffnet";
  } catch (error) { showExportError(error, "Das E-Mail-Programm konnte nicht geöffnet werden"); }
}

async function shareByWhatsapp() {
  const text = buildPlainTextLetter();
  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  try {
    if (globalThis.desktopBridge) await desktopBridge.openExternal(url);
    else window.open(url, "dinBriefWhatsapp", "noopener,noreferrer");
    elements.status.textContent = "WhatsApp geöffnet";
  } catch (error) { showExportError(error, "WhatsApp konnte nicht geöffnet werden"); }
}

async function openA4Preview() {
  render();
  if (!ensureExportReady()) return;
  await openRenderedPdf('preview');
}

function loadDeferredScript(source, isReady) {
  if (isReady()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${source}?v=${ASSET_VERSION}`;
    script.async = true;
    script.addEventListener("load", () => {
      if (isReady()) {
        resolve();
      } else {
        reject(new Error("Die Dateiausgabe konnte nicht vorbereitet werden. Bitte starte die App neu."));
      }
    });
    script.addEventListener("error", () => reject(new Error("Die Dateiausgabe konnte nicht geladen werden. Bitte starte die App neu.")));
    document.head.appendChild(script);
  });
}

function loadPdfLibraries() {
  if (globalThis.PDFLib?.PDFDocument && globalThis.fontkit) return Promise.resolve();
  if (!pdfLibrariesPromise) {
    pdfLibrariesPromise = Promise.all([
      loadDeferredScript("vendor/pdf-lib-1.17.1.min.js", () => Boolean(globalThis.PDFLib?.PDFDocument)),
      loadDeferredScript("vendor/fontkit-1.1.1.umd.min.js", () => Boolean(globalThis.fontkit)),
    ]).catch((error) => {
      pdfLibrariesPromise = null;
      throw error;
    });
  }
  return pdfLibrariesPromise;
}

async function loadPdfExporter() {
  await loadPdfLibraries();
  if (!pdfExporterPromise) {
    pdfExporterPromise = import(`./pdf-export.js?v=${ASSET_VERSION}`);
  }
  return pdfExporterPromise;
}

function loadDocxExporter() {
  if (!docxExporterPromise) {
    docxExporterPromise = import(`./docx-export.js?v=${ASSET_VERSION}`);
  }
  return docxExporterPromise;
}

async function savePdfDocument() {
  render();
  if (!ensureExportReady()) return;
  const filename = `${buildPdfFilename()}.pdf`;
  setExportBusy(elements.savePdf, true, "PDF wird erstellt …");
  try {
    const { createPdfBlob } = await loadPdfExporter();
    const blob = await createPdfBlob(state,assetExportOptions());
    const saved = await downloadBlob(blob, filename);
    elements.status.textContent = saved ? "PDF-Datei gespeichert" : "Speichern abgebrochen";
  } catch (error) {
    showExportError(error, "PDF konnte nicht erstellt werden");
  } finally {
    setExportBusy(elements.savePdf, false, "PDF speichern");
    updateCheckStatus();
  }
}

async function saveDocxDocument() {
  render();
  if (!ensureExportReady()) return;
  const filename = `${buildPdfFilename()}.docx`;
  setExportBusy(elements.saveWord, true, "Wird erstellt …");
  try {
    await loadPdfLibraries().catch(() => {});
    const { createDocxBlob } = await loadDocxExporter();
    const blob = await createDocxBlob(state,assetExportOptions());
    const saved = await downloadBlob(blob, filename);
    elements.status.textContent = saved ? "Word-Datei gespeichert" : "Speichern abgebrochen";
  } catch (error) {
    showExportError(error, "Word-Datei konnte nicht erstellt werden");
  } finally {
    setExportBusy(elements.saveWord, false, "Word-Datei speichern");
    updateCheckStatus();
  }
}

function ensureExportReady() {
  if(documentExtras?.isBusy()){elements.status.textContent="Die Dateien werden noch vorbereitet. Bitte kurz warten.";return false;}
  const issue=documentExtras?.validationIssue();
  if(issue){setActiveStep("letter");document.getElementById("letterheadOptions").open=true;elements.status.textContent=issue;return false;}
  const blockingChecks = buildReviewChecks().filter((check) => check.status === "bad");
  if (!blockingChecks.length) return true;
  setActiveStep("export");
  elements.status.textContent = `Bitte prüfe: ${blockingChecks[0].label}`;
  elements.reviewScore.focus?.();
  return false;
}

function setExportBusy(button, busy, label) {
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
  const text = document.createElement("span");
  text.className = "toggle-inspector-label";
  text.textContent = label;
  button.replaceChildren(text);
}

function showExportError(error, fallback) {
  let message = error instanceof Error && error.message ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : fallback;
  if (/ENOSPC/i.test(message)) message = "Der Speicherplatz ist voll. Bitte wähle einen anderen Speicherort.";
  else if (/EACCES|EPERM/i.test(message)) message = "Die Datei lässt sich dort nicht speichern. Bitte wähle einen anderen Ordner.";
  else if (/ENOENT|TypeError|ReferenceError|Cannot read|Failed to fetch/i.test(message)) message = fallback;
  elements.status.textContent = message;
  if(applicationView==='editor')setActiveStep("export");
}

async function saveProjectFile() {
  try {
    await documentExtras?.whenIdle();
    persist();await appStorage.flush();
    const refs=workspaceAssetRefs([{letter:state,revisions:[]}]);
    const active=documents.find(item=>item.id===activeDocumentId);
    const payload={schemaVersion:3,kind:'din-brief-document',app:'DIN-Brief Studio',savedAt:new Date().toISOString(),title:active?.title||state.subject,filing:normalizeFiling(active?.filing),letter:Object.fromEntries(Object.entries(state).filter(([key])=>key!=='signatureData')),assets:await assetStore.exportAssets(refs)};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
    if(blob.size>ARCHIVE_LIMIT)throw new Error('Die Briefdatei ist größer als 128 MB. Bitte die Anlagendateien einzeln speichern.');
    const saved=await downloadBlob(blob,`${buildPdfFilename()}.dinbrief`);
    elements.status.textContent=saved?'Briefdatei gespeichert':'Speichern abgebrochen';
  }catch(error){showExportError(error,'Briefdatei konnte nicht gespeichert werden');}
}

async function prepareProjectImport(parsed) {
  if(!isObjectRecord(parsed)||parsed.kind==='din-brief-workspace'||(parsed.schemaVersion && parsed.schemaVersion !== 1 && !([2,3].includes(parsed.schemaVersion)&&parsed.kind==='din-brief-document'))||!isObjectRecord(parsed.letter||parsed))throw new Error('Unbekanntes Dateiformat.');
  if(parsed.title!==undefined&&typeof parsed.title!=='string')throw new Error('Der Name des Briefs ist ungültig.');
  const filing=normalizeFiling(parsed.filing);
  const letter=normalizeLetterData(parsed.letter||parsed);
  const refs=workspaceAssetRefs([{letter,revisions:[]}]);
  const prepared=await assetStore.prepareImport(parsed.assets||[],refs,(bytes,name)=>documentExtras.inspect(bytes,name));
  return {letter,prepared,filing,title:(parsed.title||'').slice(0,120)};
}

async function loadProjectFile(event) {
  const file=event.target.files?.[0];if(!file)return;
  fileImportsInProgress++;
  try {
    if(file.size>ARCHIVE_LIMIT)throw new Error('Die Briefdatei ist zu groß (maximal 128 MB).');
    const owner=currentUserId;
    const {letter,prepared,filing,title}=await prepareProjectImport(JSON.parse(await file.text()));
    if(owner!==currentUserId)throw new Error('Der Arbeitsbereich wurde inzwischen gewechselt. Bitte die Datei erneut öffnen.');
    await assetStore.importAssets(prepared,owner);
    persist();const imported=createDocument(letter,title);imported.filing=filing;documents.push(imported);activateLibraryDocument(imported);
    elements.status.textContent='Briefdatei geladen';
  } catch(error) {elements.status.textContent=`Briefdatei konnte nicht geladen werden: ${error instanceof SyntaxError?'Die Datei enthält keine lesbaren Briefdaten.':error.message}`;}
  finally {elements.loadProject.value='';fileImportsInProgress--;}
}

function saveSenderProfile() {
  const name = state.senderProfileName.trim() || state.senderName.trim() || "Absenderprofil";
  const item = {
    id: elements.senderProfile.value || crypto.randomUUID(),
    name,
    senderName: state.senderName,
    senderWindowLine: state.senderWindowLine,
    senderStreet: state.senderStreet,
    senderCity: state.senderCity,
    senderContact: state.senderContact,
    senderWindowMode:state.senderWindowMode,
    senderCountry:state.senderCountry,
  };
  senderProfiles = upsertById(senderProfiles, item);
  document.getElementById('senderProfileSearch').value='';
  saveCollection(SENDER_PROFILES_KEY, senderProfiles);
  hydrateCollections();
  elements.senderProfile.value = item.id;
  addressTools?.sync();
  elements.status.textContent = "Absender gespeichert";
}

function applySenderProfile() {
  const item = senderProfiles.find((profile) => profile.id === elements.senderProfile.value);
  if (!item) return;
  prepareMajorChange("Vor dem Übernehmen des Absenders");
  ["senderName", "senderWindowLine", "senderStreet", "senderCity", "senderContact"].forEach((field) => {
    state[field] = item[field] || "";
    elements[field].value = state[field];
  });
  state.senderProfileName = item.name;
  Object.assign(state,normalizeAddressFields({...state,senderWindowMode:item.senderWindowMode,senderCountry:item.senderCountry||''}));
  elements.senderProfileName.value = item.name;
  persist();
  render();
}

async function deleteSenderProfile() {
  const id = elements.senderProfile.value;
  if (!id) return;
  const item = senderProfiles.find((profile) => profile.id === id);
  const confirmed = await requestConfirmation({
    title: "Gespeicherten Absender löschen?",
    message: `„${item?.name || "Absender"}“ wird aus deinem Adressbuch gelöscht. Die Angaben in deinen Briefen bleiben erhalten.`,
    acceptLabel: "Absender löschen",
  });
  if (!confirmed) return;
  senderProfiles = senderProfiles.filter((profile) => profile.id !== id);
  saveCollection(SENDER_PROFILES_KEY, senderProfiles);
  hydrateCollections();
  elements.status.textContent = "Absender gelöscht";
}

function saveRecipientEntry() {
  const firstRecipientLine = splitLines(state.recipient)[0] || "Empfänger";
  const name = state.recipientEntryName.trim() || firstRecipientLine;
  const item = {
    id: elements.recipientEntry.value || crypto.randomUUID(),
    name,
    recipient: state.recipient,
    customerId: state.customerId,
    contractId: state.contractId,
    theirReference: state.theirReference,
    ourReference: state.ourReference,
    recipientAddressKind:state.recipientAddressKind,
  };
  recipients = upsertById(recipients, item);
  document.getElementById('recipientEntrySearch').value='';
  saveCollection(RECIPIENTS_KEY, recipients);
  hydrateCollections();
  elements.recipientEntry.value = item.id;
  addressTools?.sync();
  elements.status.textContent = "Empfänger gespeichert";
}

function applyRecipientEntry() {
  const item = recipients.find((recipient) => recipient.id === elements.recipientEntry.value);
  if (!item) return;
  prepareMajorChange("Vor dem Übernehmen des Empfängers");
  ["recipient", "customerId", "contractId", "theirReference", "ourReference"].forEach((field) => {
    state[field] = item[field] || "";
    elements[field].value = state[field];
  });
  state.recipientEntryName = item.name;
  state.recipientAddressKind=item.recipientAddressKind||'free';
  elements.recipientEntryName.value = item.name;
  persist();
  render();
}

async function deleteRecipientEntry() {
  const id = elements.recipientEntry.value;
  if (!id) return;
  const item = recipients.find((recipient) => recipient.id === id);
  const confirmed = await requestConfirmation({
    title: "Empfänger löschen?",
    message: `„${item?.name || "Empfänger"}“ wird aus deinem Adressbuch gelöscht. Die Anschrift in deinen Briefen bleibt erhalten.`,
    acceptLabel: "Empfänger löschen",
  });
  if (!confirmed) return;
  recipients = recipients.filter((recipient) => recipient.id !== id);
  saveCollection(RECIPIENTS_KEY, recipients);
  hydrateCollections();
  elements.status.textContent = "Empfänger gelöscht";
}

function appendBodyText(text) {
  const document = normalizeBodyDocument(state.bodyDocument, state.bodyText);
  const content = state.bodyText.trim() ? document.content : [];
  state.bodyDocument = { type: "doc", content: [...content, ...bodyDocumentFromText(text).content] };
  state.bodyText = bodyDocumentText(state.bodyDocument);
  elements.bodyText.value = state.bodyText;
}

async function openPdfDialog(mode = "pdf") {
  if(applicationView==='templates'&&!await templatesUI.mayLeave())return;
  setActiveStep('export');render();
  if (!ensureExportReady()) return;
  await openRenderedPdf('print');
}

async function resetLetter() {
  const confirmed = await requestConfirmation({
    title: "Neuen Brief beginnen?",
    message: "Dein aktueller Brief bleibt unter „Meine Briefe“ gespeichert. Anschließend kannst du einen neuen Brief beginnen.",
    acceptLabel: "Neuen Brief beginnen",
  });
  if (!confirmed) return;
  replaceWithBlankLetter();
  document.getElementById("fileDialog")?.close();
  setActiveStep('addresses');elements.recipient.focus();
}

function openStartChoice() {
  if (!currentUserId || elements.startDialog.open || elements.assistantDialog.open) return;
  elements.continueDraft.hidden = !hasCurrentDocumentContent();
  elements.startDialog.showModal();
}

function continueDraft() {
  elements.startDialog.close();
  setActiveStep(hasMeaningfulDraft(state) ? activeStep : "addresses");
}

function beginManualLetter() {
  replaceWithBlankLetter();
  elements.startDialog.close();
  setActiveStep("addresses");
  elements.recipient.focus();
  elements.status.textContent = "Leerer Brief geöffnet";
}

function replaceWithBlankLetter() {
  addressTools?.reset();
  const currentDocument = documents.find(item => item.id === activeDocumentId);
  const reuseBlank = currentDocument && isLibraryPlaceholder({ ...currentDocument, letter: state });
  persist();
  documentExtras?.reset();
  historySessionDocumentId = "";
  textEditors?.resetHistory();
  clearRecoveryNotice();
  state = structuredClone(initialData);
  state.date = toDateInputValue(new Date());
  state.verticalSpacing = standardVerticalSpacing(state.layoutMode);
  if (reuseBlank) documents.find(item => item.id === activeDocumentId).title = "Neuer Brief";
  else {
    const document = createDocument(state, "Neuer Brief");
    documents.push(document);
    activeDocumentId = document.id;
  }
  updateDocumentTitle();
  hydrateForm();
  persist();
  render();
}

function beginAssistant() {
  if (!currentUserId) return;
  if (elements.startDialog.open) elements.startDialog.close();

  hydrateSelect(elements.assistantSenderProfile, senderProfiles, "Neuen Absender eingeben");
  hydrateSelect(elements.assistantRecipientEntry, recipients, "Neuen Empfänger eingeben");
  elements.assistantTemplate.value = "frei";
  elements.assistantLayout.value = "formB";
  elements.assistantSenderProfile.value = "";
  elements.assistantRecipientEntry.value = "";
  elements.assistantSenderName.value = state.senderName || "";
  elements.assistantSenderStreet.value = state.senderStreet || "";
  elements.assistantSenderCity.value = state.senderCity || "";
  document.getElementById('assistantSenderCountry').value=state.senderCountry||'';
  elements.assistantSenderContact.value = state.senderContact || "";
  elements.assistantRecipient.value = "";
  elements.assistantCustomerId.value = "";
  elements.assistantContractId.value = "";
  elements.assistantTheirReference.value = "";
  elements.assistantOurReference.value = "";
  elements.assistantPlace.value = state.place || "";
  elements.assistantDate.value = toDateInputValue(new Date());
  elements.assistantSignature.value = splitLines(state.senderName)[0] || "";
  elements.assistantAttachments.value = "";
  elements.assistantMarks.checked = true;
  elements.assistantPunch.checked = true;
  elements.assistantConfirmation.value = "written";
  prefillAssistantTemplate("frei");
  updateAssistantTemplateHint();
  assistantDraft = null;
  showAssistantStep(1);
  if (!elements.assistantDialog.open) elements.assistantDialog.showModal();
}

function cancelAssistant() {
  elements.assistantDialog.close();
  assistantDraft = null;
  if(applicationView==='library')document.getElementById("newDocumentMore").focus();
}

function prefillAssistantTemplate(templateKey) {
  const template = templates[templateKey] || templates.frei;
  const paragraphs = String(template.bodyText || "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  elements.assistantSubject.value = templateKey === "frei" ? "" : template.subject;
  elements.assistantSalutation.value = template.salutation;
  elements.assistantSituation.value = templateKey === "frei" ? "" : paragraphs[0] || "";
  elements.assistantRequest.value = templateKey === "frei" ? "" : paragraphs[1] || "";
  elements.assistantNotes.value = templateKey === "frei" ? "" : paragraphs.slice(2).join("\n\n");
  elements.assistantClosing.value = template.closing;
}

function updateAssistantTemplateHint() {
  const presentation = templatePresentation[elements.assistantTemplate.value] || templatePresentation.frei;
  elements.assistantTemplateHint.textContent = `${presentation[0]}: ${presentation[1]}. Die Formulierungen kannst du in Schritt 4 anpassen.`;
}

function applyAssistantSenderProfile() {
  const item = senderProfiles.find((profile) => profile.id === elements.assistantSenderProfile.value);
  if (!item) return;
  elements.assistantSenderName.value = item.senderName || "";
  elements.assistantSenderStreet.value = item.senderStreet || "";
  elements.assistantSenderCity.value = item.senderCity || "";
  document.getElementById('assistantSenderCountry').value=item.senderCountry||'';
  elements.assistantSenderContact.value = item.senderContact || "";
  elements.assistantSignature.value = splitLines(item.senderName)[0] || "";
}

function applyAssistantRecipientEntry() {
  const item = recipients.find((recipient) => recipient.id === elements.assistantRecipientEntry.value);
  if (!item) return;
  elements.assistantRecipient.value = item.recipient || "";
  elements.assistantCustomerId.value = item.customerId || "";
  elements.assistantContractId.value = item.contractId || "";
  elements.assistantTheirReference.value = item.theirReference || "";
  elements.assistantOurReference.value = item.ourReference || "";
}

function showAssistantStep(step) {
  assistantStep = clamp(Number(step) || 1, 1, 6);
  document.querySelectorAll("[data-assistant-step]").forEach((panel) => {
    const active = Number(panel.dataset.assistantStep) === assistantStep;
    panel.hidden = !active;
    panel.classList.toggle("is-active", active);
  });
  elements.assistantProgressText.textContent = `Schritt ${assistantStep} von 6`;
  elements.assistantProgressBar.style.width = `${(assistantStep / 6) * 100}%`;
  elements.assistantBack.hidden = assistantStep === 1;
  elements.assistantNext.hidden = assistantStep === 6;
  elements.assistantApply.hidden = assistantStep !== 6;
  elements.assistantMessage.textContent = "";
  if (assistantStep === 6) {
    assistantDraft = collectAssistantDraft();
    renderAssistantSummary(assistantDraft);
  }
  document.querySelector(`[data-assistant-step="${assistantStep}"] h3`)?.focus?.();
}

function advanceAssistant() {
  if (!validateAssistantStep(assistantStep)) return;
  if (assistantStep < 6) showAssistantStep(assistantStep + 1);
}

function validateAssistantStep(step) {
  const panel = document.querySelector(`[data-assistant-step="${step}"]`);
  const invalid = [...(panel?.querySelectorAll("[required]") || [])].find((control) => !control.checkValidity());
  if (invalid) {
    invalid.reportValidity();
    elements.assistantMessage.textContent = "Bitte fülle die markierten Pflichtfelder aus.";
    return false;
  }

  if (step === 3) {
    const fit = fitAddressBlock(elements.assistantRecipient.value);
    if (!fit.fits) {
      elements.assistantMessage.textContent =
        "Die Empfängeranschrift ist für das Anschriftfeld zu lang. Bitte kürze sie oder verteile sie übersichtlicher.";
      elements.assistantRecipient.focus();
      return false;
    }
  }

  if (step === 5 && !isValidIsoDate(elements.assistantDate.value)) {
    elements.assistantMessage.textContent = "Bitte wähle ein gültiges Briefdatum.";
    elements.assistantDate.focus();
    return false;
  }

  elements.assistantMessage.textContent = "";
  return true;
}

function collectAssistantDraft() {
  const senderName = elements.assistantSenderName.value.trim();
  const signatureFallback = elements.assistantSignature.value.trim();
  const senderWindow=buildSenderLine({senderName,senderStreet:elements.assistantSenderStreet.value,senderCity:elements.assistantSenderCity.value,senderCountry:document.getElementById('assistantSenderCountry').value});
  const bodyParts = [
    elements.assistantSituation.value.trim(),
    elements.assistantRequest.value.trim(),
    elements.assistantDeadline.value ? `Ich bitte um Erledigung bis zum ${formatDate(elements.assistantDeadline.value)}.` : "",
    elements.assistantNotes.value.trim(),
    elements.assistantConfirmation.value === "written"
      ? "Bitte bestätigen Sie mir den Eingang und die weitere Bearbeitung dieses Schreibens schriftlich."
      : "",
  ].filter(Boolean);

  const draft={
    ...normalizeDocumentExtras({}),
    layoutMode: elements.assistantLayout.value === "formA" ? "formA" : "formB",
    template: templates[elements.assistantTemplate.value] ? elements.assistantTemplate.value : "frei",
    bodyFont: state.bodyFont,
    bodyFontSize: state.bodyFontSize,
    showMarks: elements.assistantMarks.checked,
    showPunch: elements.assistantPunch.checked,
    senderProfileName: "",
    senderName: senderName || signatureFallback,
    senderWindowLine: senderWindow,
    senderWindowMode:'auto',senderCountry:document.getElementById('assistantSenderCountry').value.trim(),recipientAddressKind:'free',
    senderStreet: elements.assistantSenderStreet.value.trim(),
    senderCity: elements.assistantSenderCity.value.trim(),
    senderContact: elements.assistantSenderContact.value.trim(),
    recipientEntryName: "",
    recipient: elements.assistantRecipient.value.trim(),
    customerId: elements.assistantCustomerId.value.trim(),
    contractId: elements.assistantContractId.value.trim(),
    theirReference: elements.assistantTheirReference.value.trim(),
    ourReference: elements.assistantOurReference.value.trim(),
    attachments: elements.assistantAttachments.value.trim(),
    place: elements.assistantPlace.value.trim(),
    date: elements.assistantDate.value,
    subject: elements.assistantSubject.value.trim(),
    salutation: elements.assistantSalutation.value.trim(),
    bodyText: bodyParts.join("\n\n"),
    closing: elements.assistantClosing.value.trim(),
    verticalSpacing: standardVerticalSpacing(elements.assistantLayout.value),
  };
  return fillTemplateFields(draft).letter;
}

function renderAssistantSummary(draft) {
  const pageCount = estimateFlowPageCount(draft);
  const unresolved = findUnresolvedPlaceholders(draft);
  elements.assistantSummary.innerHTML = `
    <dl>
      <div><dt>Anliegen</dt><dd>${escapeHtml(templatePresentation[draft.template]?.[0] || "Eigener Brief")}</dd></div>
      <div><dt>Empfänger</dt><dd>${linesToHtml(draft.recipient)}</dd></div>
      <div><dt>Absender</dt><dd>${escapeHtml(draft.senderWindowLine)}</dd></div>
      <div><dt>Betreff</dt><dd>${escapeHtml(draft.subject)}</dd></div>
      <div><dt>Umfang (geschätzt)</dt><dd>${pageCount} A4-Seite${pageCount === 1 ? "" : "n"}</dd></div>
    </dl>
    <div class="assistant-letter-text">
      <strong>${escapeHtml(draft.salutation)}</strong>
      ${paragraphsToHtml(draft.bodyText)}
      <p>${escapeHtml(draft.closing)}<br />${escapeHtml(draft.senderName)}</p>
    </div>
    ${unresolved.length ? `<p class="assistant-summary-warning">Noch offene Platzhalter: ${escapeHtml([...new Set(unresolved.map((item) => item.value))].join(", "))}</p>` : ""}
  `;
}

function applyAssistantDraft(event) {
  event.preventDefault();
  for (let step = 1; step <= 5; step += 1) {
    if (!validateAssistantStep(step)) {
      showAssistantStep(step);
      validateAssistantStep(step);
      return;
    }
  }

  assistantDraft = collectAssistantDraft();
  const unresolved = findUnresolvedPlaceholders(assistantDraft);
  if (unresolved.length) {
    showAssistantStep(4);
    elements.assistantMessage.textContent = `Bitte ersetze zuerst die offenen Platzhalter: ${[...new Set(unresolved.map((item) => item.value))].join(", ")}`;
    return;
  }
  if (!fitSingleLine(assistantDraft.senderWindowLine).fits) {
    showAssistantStep(2);
    elements.assistantMessage.textContent = "Die automatisch erzeugte Absenderzeile ist zu lang. Bitte kürze Name oder Anschrift.";
    return;
  }

  // Die Schreibhilfe beginnt immer einen neuen Brief und überschreibt nie den geöffneten.
  replaceWithBlankLetter();
  state = normalizeLetterData(assistantDraft);
  const assistantDocument = documents.find(item => item.id === activeDocumentId);
  if (assistantDocument) assistantDocument.title = (assistantDraft.subject.trim() || "Neuer Brief").slice(0, 120);
  updateDocumentTitle();
  hydrateForm();
  persist();
  render();
  elements.assistantDialog.close();
  assistantDraft = null;
  setActiveStep("letter");
  elements.status.textContent = "Dein Brief ist vorbereitet. Du kannst ihn jetzt bearbeiten.";
  focusWritingField("subject");
}

function requestConfirmation({ title, message, acceptLabel }) {
  if (confirmResolver) resolveConfirmation(false);
  elements.confirmDialogTitle.textContent = title;
  elements.confirmDialogMessage.textContent = message;
  elements.confirmAccept.textContent = acceptLabel;
  elements.confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function resolveConfirmation(result) {
  if (elements.confirmDialog.open) elements.confirmDialog.close();
  const resolve = confirmResolver;
  confirmResolver = null;
  resolve?.(Boolean(result));
}

function updateConnectionStatus() {
  const offline = navigator.onLine === false;
  document.body.classList.toggle("offline", offline);
  elements.connectionStatus.hidden = !offline;
  elements.connectionStatus.textContent = offline ? "Offline" : "";
  elements.connectionStatus.title = "Du kannst deine Briefe weiter bearbeiten und speichern.";
}

function setDateToday() {
  state.date = toDateInputValue(new Date());
  elements.date.value = state.date;
  persist();
  render();
  elements.status.textContent = "Datum auf heute gesetzt";
}

function buildPlainTextLetter() {
  return [
    state.recipient,
    "",
    senderPlainLines().join("\n"),
    "",
    [state.place, formatDate(state.date)].filter(Boolean).join(", "),
    "",
    referencePlainLines().join("\n"),
    "",
    state.subject,
    "",
    state.salutation,
    "",
    state.bodyText,
    "",
    state.closing,
    "",
    state.senderName,
    "",
    attachmentsPlainText(),
  ]
    .filter((part, index, parts) => part || parts[index - 1])
    .join("\n");
}

function referencePlainLines() {
  return [
    ["Kundennummer", state.customerId],
    ["Vertragsnummer", state.contractId],
    ["Ihr Zeichen", state.theirReference],
    ["Unser Zeichen", state.ourReference],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`);
}

function senderPlainLines() {
  return [state.senderStreet, state.senderCity,state.senderCountry.toLocaleUpperCase('de-DE'), state.senderContact].filter(Boolean);
}

function senderWindowLine() {
  return effectiveSenderLine(state);
}

function attachmentsPlainText() {
  const attachments = splitLines(state.attachments);
  if (!attachments.length) return "";
  return ["Anlagen", ...attachments].join("\n");
}

function buildPdfFilename() {
  const datePart = state.date || toDateInputValue(new Date());
  const subjectPart = slugify(state.subject || "brief");
  const recipientLine = splitLines(state.recipient)[0] || "empfaenger";
  return `${datePart}-${subjectPart}-${slugify(recipientLine)}`;
}

function defaultSnippets() {
  return [
    {
      id: "eingang-bestaetigen",
      name: "Eingang bestätigen",
      text: "Bitte bestätigen Sie mir den Eingang dieses Schreibens schriftlich.",
    },
    {
      id: "fristsetzung",
      name: "Fristsetzung",
      text: "Bitte erledigen Sie die Angelegenheit bis spätestens zum [Datum].",
    },
    {
      id: "rueckfragen",
      name: "Rückfragen",
      text: "Für Rückfragen stehe ich Ihnen gern zur Verfügung.",
    },
  ];
}

function upsertById(items, item) {
  return [...items.filter((existing) => existing.id !== item.id), item];
}

function stableId(value) {
  return `${slugify(value)}-${Date.now().toString(36)}`;
}

async function downloadBlob(blob, filename) {
  if (globalThis.desktopBridge) return desktopBridge.saveFile(filename, new Uint8Array(await blob.arrayBuffer()));
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

function saveDocumentLibrary() {
  if (!currentUserId) return;
  appStorage.setItem(accountStorageKey(LIBRARY_KEY, currentUserId), JSON.stringify(documents));
  appStorage.setItem(accountStorageKey(ACTIVE_DOCUMENT_KEY, currentUserId), activeDocumentId);
  syncManager?.observe();
}

function updateDocumentTitle() {
  const active = documents.find(item => item.id === activeDocumentId);
  document.getElementById("documentTitle").value = active?.title || "Unbenannter Brief";
  filingTools?.refresh();
}

function clearRecoveryNotice() {
  lastMajorChange = null;
  document.getElementById("recoveryNotice").hidden = true;
}

function showRecoveryNotice(item, version) {
  if (!version) return;
  lastMajorChange = { documentId: item.id, versionId: version.id };
  document.getElementById("recoveryNoticeText").textContent = "Die bisherige Fassung wurde gesichert.";
  document.getElementById("recoveryNotice").hidden = false;
}

function prepareMajorChange(label) {
  persist();
  const item = documents.find(value => value.id === activeDocumentId && !value.deletedAt);
  if (!item || !hasMeaningfulDraft(item.letter)) return;
  const version = rememberVersion(item, label, { force: true });
  saveDocumentLibrary();
  showRecoveryNotice(item, version);
}

function activateLibraryDocument(item,{openEditor=true}={}) {
  if(openEditor)setApplicationView('editor');
  addressTools?.reset();
  documentExtras?.reset();
  activeDocumentId = item.id;
  historySessionDocumentId = "";
  textEditors?.resetHistory();
  clearRecoveryNotice();
  state = normalizeLetterData(item.letter);
  hydrateForm(); updateDocumentTitle(); persist(); render();
}

function renderDocumentLibrary() {
  filingTools?.refresh();
  const list=document.getElementById('documentList'),filters=filingTools?.filters()||{},query=document.getElementById('librarySearch').value,trash=libraryView==='trash';
  const savedDocuments=documents.filter(item=>!isLibraryPlaceholder(item));
  for(const [id,selected] of [['showActiveDocuments',libraryView==='active'&&filters.status!=='draft'],['showDraftDocuments',libraryView==='active'&&filters.status==='draft'],['showReminders',libraryView==='reminders'],['showTrash',trash]])document.getElementById(id).setAttribute('aria-pressed',String(selected));
  document.getElementById('trashHint').hidden=!trash;
  document.getElementById('remindersHint').hidden=libraryView!=='reminders';
  document.getElementById('remindersHint').textContent=libraryDueOnly?'Fällige Erinnerungen für heute oder ein früheres Datum.':'Deine offenen Erinnerungen, nach dem gewählten Datum geordnet.';
  const visible=queryDocuments(savedDocuments,{...filters,query,view:libraryView,dueOnly:libraryDueOnly});
  document.getElementById('libraryResultCount').textContent=visible.length+' '+(visible.length===1?'Brief':'Briefe');
  document.getElementById('libraryDateHeading').textContent=trash?'Gelöscht':'Bearbeitet';
  document.getElementById('libraryListHeading').hidden=!visible.length;
  document.getElementById('resetLibraryFilters').hidden=!(query||filters.group||filters.status||libraryDueOnly||filters.sort&&filters.sort!=='updated');
  const preview=trash?null:visible.find(item=>item.id===activeDocumentId)||visible[0];
  renderLibraryPreview({root:document.getElementById('libraryContinuation'),item:preview,activeId:activeDocumentId});
  document.getElementById('libraryLayout').dataset.hasPreview=String(Boolean(preview));
  const empty=document.getElementById('libraryEmpty');empty.hidden=visible.length>0;
  const filtered=Boolean(query||filters.group||filters.status||libraryDueOnly),firstStart=!filtered&&!trash&&libraryView!=='reminders';
  // Leere Ablage: keine „0 Briefe“ und keine Filter, solange es nichts zu filtern gibt.
  document.querySelector('.library-secondary-tools').hidden=!visible.length&&!filtered;
  document.getElementById('libraryEmptyTitle').textContent=filtered?'Kein passender Brief gefunden':trash?'Dein Papierkorb ist leer':libraryView==='reminders'?'Keine offenen Erinnerungen':'Platz für deinen ersten Brief';
  document.getElementById('libraryEmptyText').textContent=filtered?'Versuche einen anderen Suchbegriff oder setze die Filter zurück.':trash?'Hier bleiben entfernte Briefe, bis du sie wiederherstellst oder endgültig löschst.':libraryView==='reminders'?'Eine Erinnerung kannst du im Menü eines Briefs unter „Ablage bearbeiten“ festlegen.':'Beginne mit einem leeren Brief oder wähle eine passende Vorlage.';
  document.getElementById('libraryEmptyActions').hidden=!firstStart;
  renderLibraryRows({list,documents:visible,activeId:activeDocumentId,
    onOpen(item){persist();activateLibraryDocument(item);setActiveStep('letter');document.querySelector('.workflow-step.active').focus();},
    onHistory:item=>openDocumentHistory(item.id),onFiling:item=>filingTools.open(item.id),
    onCopy(item){const suffix=' – Kopie',copy=createDocument(item.letter,item.title.slice(0,120-suffix.length)+suffix);copy.filing.group=normalizeFiling(item.filing).group;documents.push(copy);saveDocumentLibrary();renderDocumentLibrary();elements.status.textContent='Brief kopiert';},
    onRestore(item){restoreFromTrash(item);saveDocumentLibrary();libraryView='active';renderDocumentLibrary();elements.status.textContent='Brief wieder unter „Meine Briefe“ verfügbar';},
    async onPurge(item){
      const accepted=await requestConfirmation({title:'Brief endgültig löschen?',message:'„'+item.title+'“ und seine früheren Fassungen werden aus diesem Arbeitsbereich entfernt. Das lässt sich nicht rückgängig machen. Bereits erstellte Sicherungsdateien bleiben erhalten.',acceptLabel:'Endgültig löschen'});
      if(!accepted)return;documents=documents.filter(value=>value.id!==item.id);saveDocumentLibrary();renderDocumentLibrary();await pruneDocumentAssets();elements.status.textContent='Brief endgültig gelöscht';
    },
    async onTrash(item){
      const accepted=await requestConfirmation({title:'In den Papierkorb verschieben?',message:'„'+item.title+'“ bleibt mit seinen früheren Fassungen im Papierkorb erhalten. Du kannst den Brief dort wiederherstellen.',acceptLabel:'In den Papierkorb'});
      if(!accepted)return;persist();moveToTrash(item);
      if(activeDocumentId===item.id){const next=documents.find(value=>!value.deletedAt)||createDocument(structuredClone(initialData),'Neuer Brief');if(!documents.includes(next))documents.push(next);activateLibraryDocument(next,{openEditor:false});}else saveDocumentLibrary();
      renderDocumentLibrary();elements.status.textContent='Brief in den Papierkorb verschoben';
    }
  });
}

function openDocumentHistory(id) {
  persist();
  const item = documents.find(value => value.id === id && !value.deletedAt);
  if (!item) return;
  historyDocumentId = id;
  document.getElementById("historyDocumentName").textContent = item.title;
  renderDocumentHistory();
  document.getElementById("historyDialog").showModal();
}

function renderDocumentHistory(versionId = "") {
  const item = documents.find(value => value.id === historyDocumentId && !value.deletedAt);
  if (!item) return;
  const list = document.getElementById("historyList"); list.replaceChildren();
  const entries = [{ id: "", title: item.title, letter: item.letter, label: "Aktueller Brief", savedAt: item.updatedAt }, ...[...item.revisions].reverse()];
  for (const entry of entries) {
    const button = document.createElement("button"); button.type = "button"; button.className = "history-entry"; button.dataset.versionId = entry.id;
    const label = document.createElement("strong"); label.textContent = entry.label;
    const time = document.createElement("span"); time.textContent = new Date(entry.savedAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
    button.append(label, time); button.addEventListener("click", () => showVersionPreview(item, entry)); list.append(button);
  }
  document.getElementById("historyEmpty").hidden = item.revisions.length > 0;
  showVersionPreview(item, entries.find(entry => entry.id === versionId) || entries[0]);
}

function showVersionPreview(item, entry) {
  selectedVersionId = entry.id;
  document.querySelectorAll(".history-entry").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.versionId === entry.id)));
  document.getElementById("restoreVersion").disabled = !entry.id;
  document.getElementById("historyPreviewTitle").textContent = entry.id ? "Gesicherte Fassung" : "Aktueller Brief";
  document.getElementById("historyPreviewInfo").textContent = entry.id ? `${entry.label} · Vorschau, noch nicht übernommen` : "Du siehst den zuletzt gespeicherten Stand.";
  const letter = normalizeLetterData(entry.letter), typography = normalizeTypography(letter);
  const metadata = document.getElementById("historyMetadata"); metadata.replaceChildren();
  const extraMetadata = document.getElementById("historyExtraMetadata"); extraMetadata.replaceChildren();
  const references = [["Kundennummer", letter.customerId], ["Vertragsnummer", letter.contractId], ["Ihr Zeichen", letter.theirReference], ["Unser Zeichen", letter.ourReference]].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join("\n");
  const values = [
    ["Name in der Briefübersicht", entry.title],
    ["Betreff", letter.subject], ["Datum", [letter.place, letter.date ? formatDate(letter.date) : ""].filter(Boolean).join(", ")],
    ["Schrift", `${typography.family} · ${typography.fontSizePt} Punkt`],
    ["Absender", [letter.senderName, letter.senderStreet, letter.senderCity, letter.senderCountry.toLocaleUpperCase('de-DE'), letter.senderContact].filter(Boolean).join("\n")],
    ["Absenderzeile im Fenster", letter.senderWindowLine], ["Empfänger", letter.recipient],
    ["Bezüge", references], ["Briefbogen", `${letter.layoutMode === "formA" ? "Form A" : "Form B"} · Faltmarken ${letter.showMarks ? "an" : "aus"} · Lochmarke ${letter.showPunch ? "an" : "aus"}`],
    ["Briefkopf",letter.letterhead.enabled?[letter.letterhead.title,letter.letterhead.subtitle,letter.letterhead.contact,letter.letterhead.logo?`Logo: ${letter.letterhead.logo.name}`:""].filter(Boolean).join("\n"):"Ohne eigenen Briefkopf"],
    ["Fußzeile",letter.letterhead.enabled?letter.letterhead.footer:""],
    ["Anlagendateien",letter.attachmentFiles.map(ref=>ref.name).join("\n")],
    ["Unterschrift als Bild",letter.signatureImage?.name||""],
  ];
  for (const [label, value] of values) {
    if (!value) continue;
    const term = document.createElement("dt"), description = document.createElement("dd"); term.textContent = label; description.textContent = value;
    (["Name in der Briefübersicht", "Betreff", "Datum", "Schrift"].includes(label) ? metadata : extraMetadata).append(term, description);
  }
  const preview = document.getElementById("historyPreview"); preview.replaceChildren();
  preview.style.setProperty("--history-font", `"${typography.family}"`); preview.style.setProperty("--history-size", `${typography.fontSizePt}pt`);
  const paragraph = text => { if (text) { const p = document.createElement("p"); p.textContent = text; preview.append(p); } };
  paragraph(letter.salutation);
  const body = document.createElement("div"); body.innerHTML = bodyDocumentHtml(letter.bodyDocument); preview.append(body);
  paragraph(letter.closing); paragraph(letter.senderName);
  if (letter.attachments) paragraph(`Anlagen\n${letter.attachments}`);
}

function useDocumentVersion(item, version) {
  const previous = restoreVersion(item, version);
  activateLibraryDocument(item);
  for (const id of ["historyDialog", "fileDialog"]) document.getElementById(id).close();
  showRecoveryNotice(item, previous);
  elements.status.textContent = "Frühere Fassung wiederhergestellt";
}

async function importWorkspaceText(text) {
  fileImportsInProgress++;
  try {
    if (text.length > ARCHIVE_LIMIT) throw new Error("Die Datei ist zu groß (maximal 128 MB).");
    const parsed = JSON.parse(text);
    if(!isObjectRecord(parsed))throw new Error("Unbekanntes Dateiformat.");
    const owner=currentUserId;
    if (parsed.kind === "din-brief-workspace") {
      const archive = parseWorkspaceArchive(text);
      const prepared=await assetStore.prepareImport(archive.assets,workspaceAssetRefs(archive.documents,archive.letterheads),(bytes,name)=>documentExtras.inspect(bytes,name));
      const trashCount = archive.documents.filter(item => item.deletedAt).length;
      const accepted = await requestConfirmation({ title: "Sicherung einlesen?", message: `${archive.documents.length - trashCount} ${archive.documents.length - trashCount === 1 ? "Brief" : "Briefe"} und ${trashCount} ${trashCount === 1 ? "Brief" : "Briefe"} im Papierkorb werden mit ihren früheren Fassungen hinzugefügt. Gespeicherte Adressen, Textbausteine und eigene Wörter werden ebenfalls übernommen. Bestehende Daten bleiben erhalten.`, acceptLabel: "Daten hinzufügen" });
      if (!accepted) return;
      if(owner!==currentUserId)throw new Error("Der Arbeitsbereich wurde inzwischen gewechselt. Bitte die Datei erneut einlesen.");
      await assetStore.importAssets(prepared,owner);
      persist();
      documents.push(...archive.documents.map(item => importDocument(item, normalizeLetterData)));
      const merge = (current, incoming) => [...current, ...incoming.map(item => ({ ...item, id: crypto.randomUUID() }))];
      senderProfiles = merge(senderProfiles, archive.senderProfiles); recipients = merge(recipients, archive.recipients); snippets = merge(snippets, archive.snippets);
      personalWords = normalizePersonalWords([...personalWords, ...archive.personalWords]);
      letterheads=[...letterheads,...archive.letterheads.map(item=>({...item,id:crypto.randomUUID()}))];
      saveCollection(LETTERHEADS_KEY,letterheads);
      saveCollection(PERSONAL_WORDS_KEY, personalWords); spellingTools.setPersonalWords(personalWords);
      saveCollection(SENDER_PROFILES_KEY, senderProfiles); saveCollection(RECIPIENTS_KEY, recipients); saveCollection(SNIPPETS_KEY, snippets);
      saveDocumentLibrary(); hydrateCollections(); renderDocumentLibrary(); documentExtras.sync();
      elements.status.textContent = "Daten aus der Sicherung hinzugefügt";
    } else {
      const {letter,prepared,filing,title}=await prepareProjectImport(parsed);
      if(owner!==currentUserId)throw new Error("Der Arbeitsbereich wurde inzwischen gewechselt. Bitte die Datei erneut öffnen.");
      await assetStore.importAssets(prepared,owner);
      persist();const item=createDocument(letter,title);item.filing=filing;documents.push(item);activateLibraryDocument(item);setApplicationView("editor");
      elements.status.textContent = "Brief als neues Dokument geöffnet";
    }
    await appStorage.flush();
  } catch (error) { elements.status.textContent = error instanceof SyntaxError ? "Die Datei konnte nicht gelesen werden. Bitte wähle eine Briefdatei oder eine Sicherung von DIN-Brief Studio." : `Einlesen fehlgeschlagen: ${error.message}`; }
  finally {fileImportsInProgress--;}
}

document.getElementById("documentTitle").addEventListener("input", event => {
  const active = documents.find(item => item.id === activeDocumentId);
  if (active) {
    updateDocument(active, state, { title: event.target.value.trim() || "Unbenannter Brief", forceHistory: historySessionDocumentId !== active.id });
    historySessionDocumentId = active.id;
    schedulePersist();
  }
});
document.getElementById("openLibrary").addEventListener("click",async()=>{if(applicationView!=="templates"||await templatesUI.mayLeave())showLibrary();});
document.getElementById("openTemplates").addEventListener("click",()=>showTemplates());
document.getElementById("resumeActiveDocument").addEventListener("click",()=>{
  const id=document.getElementById('resumeActiveDocument').dataset.documentId,item=documents.find(item=>item.id===id&&!item.deletedAt);
  if(!item)return;
  if(id===activeDocumentId){setApplicationView('editor');updateOverflowWarning();}
  else{persist();activateLibraryDocument(item);setActiveStep('letter');}
});
document.getElementById('startFirstLetter').addEventListener('click',newLibraryDocument);
document.getElementById('browseFirstTemplate').addEventListener('click',()=>showTemplates());
document.getElementById("librarySearch").addEventListener("input", renderDocumentLibrary);
document.getElementById("showActiveDocuments").addEventListener("click",()=>{libraryView="active";libraryDueOnly=false;document.getElementById("libraryStatusFilter").value="";renderDocumentLibrary();});
document.getElementById("showDraftDocuments").addEventListener("click",()=>{libraryView="active";libraryDueOnly=false;document.getElementById("libraryStatusFilter").value="draft";renderDocumentLibrary();});
document.getElementById("showTrash").addEventListener("click", () => { libraryView = "trash";libraryDueOnly=false;document.getElementById('libraryStatusFilter').value=''; renderDocumentLibrary(); });
document.getElementById('showReminders').addEventListener('click',()=>{libraryView='reminders';libraryDueOnly=false;document.getElementById('libraryStatusFilter').value='';document.getElementById('librarySort').value='reminder';renderDocumentLibrary();});
document.getElementById("openHistory").addEventListener("click", () => { document.getElementById("fileDialog").close(); openDocumentHistory(activeDocumentId); });
document.getElementById("saveVersion").addEventListener("click", async () => {
  persist();
  const item = documents.find(value => value.id === historyDocumentId && !value.deletedAt);
  if (!item) return;
  const previous = item.revisions?.at(-1);
  // Eine bereits gesicherte, unveränderte Fassung wird nicht umbenannt.
  const version = rememberVersion(item, "Automatisch gesichert", { force: true });
  const created = Boolean(version) && version !== previous;
  if (created) version.label = "Selbst gesichert";
  saveDocumentLibrary();
  try { await appStorage.flush(); renderDocumentHistory(version.id); elements.status.textContent = created ? "Fassung gesichert" : "Dieser Stand ist bereits als Fassung gesichert"; }
  catch { elements.status.textContent = "Fassung konnte nicht gespeichert werden. Bitte alle Daten sichern."; }
});
document.getElementById("restoreVersion").addEventListener("click", async () => {
  const item = documents.find(value => value.id === historyDocumentId && !value.deletedAt);
  const version = item?.revisions.find(value => value.id === selectedVersionId);
  if (!version) return;
  const accepted = await requestConfirmation({ title: "Diese Fassung wiederherstellen?", message: "Du arbeitest anschließend mit der ausgewählten Fassung weiter. Der jetzige Brief bleibt als frühere Fassung erhalten.", acceptLabel: "Fassung wiederherstellen" });
  if (accepted) useDocumentVersion(item, version);
});
document.getElementById("undoMajorChange").addEventListener("click", () => {
  const item = documents.find(value => value.id === lastMajorChange?.documentId && value.id === activeDocumentId && !value.deletedAt);
  const version = item?.revisions.find(value => value.id === lastMajorChange?.versionId);
  if (!version) { clearRecoveryNotice(); return; }
  persist(); useDocumentVersion(item, version);
});
document.getElementById("dismissRecoveryNotice").addEventListener("click", clearRecoveryNotice);
async function newLibraryDocument() { if(applicationView==='templates'&&!await templatesUI.mayLeave())return; const group=filingTools?.filters().group||""; replaceWithBlankLetter();if(group.startsWith("group:")){const active=documents.find(item=>item.id===activeDocumentId);active.filing.group=group.slice(6);saveDocumentLibrary();filingTools.refresh();} setApplicationView("editor"); setActiveStep("addresses"); elements.recipient.focus(); }
document.getElementById("newDocument").addEventListener("click", newLibraryDocument);

// „Neuer Brief“: Hauptklick beginnt einen leeren Brief, das kleine Menü bietet Vorlage und Schreibhilfe an.
const newDocumentMenu = document.getElementById("newDocumentMenu");
const newDocumentMenuItems = () => [...newDocumentMenu.querySelectorAll('[role="menuitem"]')];
newDocumentMenu.addEventListener("click", (event) => { if (event.target.closest('[role="menuitem"]')) newDocumentMenu.hidePopover(); }, true);
newDocumentMenu.addEventListener("toggle", (event) => {
  document.getElementById("newDocumentMore").setAttribute("aria-expanded", String(event.newState === "open"));
  if (event.newState === "open") newDocumentMenuItems()[0]?.focus();
});
newDocumentMenu.addEventListener("keydown", (event) => {
  const items = newDocumentMenuItems(), index = items.indexOf(document.activeElement);
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  items[(next + items.length) % items.length].focus();
});
document.getElementById("newBlankDocument").addEventListener("click", newLibraryDocument);
document.getElementById("newFromTemplateMenu").addEventListener("click", () => showTemplates());
document.getElementById("previewZoom").addEventListener("change", () => {
  const area = elements.letterPage.closest(".preview-area");
  area.scrollLeft = 0; area.scrollTop = 0;
  updatePreviewZoomControls();
  updateOverflowWarning();
});
document.getElementById("previewZoomOut").addEventListener("click", () => stepPreviewZoom(-1));
document.getElementById("previewZoomIn").addEventListener("click", () => stepPreviewZoom(1));
document.getElementById("toggleInspector").addEventListener("click", () => {
  setInspectorVisible(document.body.classList.contains("inspector-hidden"));
  updateOverflowWarning();
});
document.getElementById("exportWorkspace").addEventListener("click", async () => {
  try {
    await documentExtras?.whenIdle();
    persist(); await appStorage.flush();
    const archive = { kind: "din-brief-workspace", schemaVersion: 4, createdAt: new Date().toISOString(), documents, senderProfiles, recipients, snippets, personalWords, letterheads, assets:await assetStore.exportAssets(workspaceAssetRefs(documents,letterheads)) };
    const blob=new Blob([JSON.stringify(archive,null,2)],{type:"application/json"});
    if(blob.size>ARCHIVE_LIMIT)throw new Error("Die Sicherung ist größer als 128 MB. Bitte große Anlagendateien zusätzlich einzeln speichern.");
    const saved = await downloadBlob(blob, `DIN-Brief-Studio-Sicherung-${toDateInputValue(new Date())}.json`);
    elements.status.textContent = saved ? "Vollständige Sicherung gespeichert" : "Sicherung abgebrochen";
  } catch (error) { showExportError(error, "Sicherung fehlgeschlagen"); }
});
document.getElementById("importWorkspace").addEventListener("change", async event => {
  const file = event.target.files?.[0]; if (file) { if (file.size > ARCHIVE_LIMIT) elements.status.textContent = "Die Datei ist zu groß (maximal 128 MB)."; else await importWorkspaceText(await file.text()); } event.target.value = "";
});
document.getElementById("nativeOpen").addEventListener("click", async () => {
  if (!globalThis.desktopBridge) return elements.loadProject.click();
  try { const file = await desktopBridge.openFile(); if (file) await importWorkspaceText(file.text); } catch (error) { showExportError(error, "Öffnen fehlgeschlagen"); }
});
appStorage.subscribe(status => {
  elements.status.textContent = status === "saved" ? "Lokal gespeichert" : status === "pending" ? "Wird lokal gespeichert …" : "Speichern fehlgeschlagen. Bitte unter „Meine Briefe“ alle Daten sichern.";
  elements.status.dataset.saveState = status;
});
globalThis.studioFlush = async () => { await documentExtras?.whenIdle();persist();await appStorage.flush(); };
globalThis.studioBeforeClose = async () => {
  if(applicationView==='templates'&&!await templatesUI.mayLeave())return false;
  if(detailsDraftSnapshot&&elements.detailsDialog.open){
    // Ungespeicherte Briefdetails nicht stillschweigend verlieren.
    if(JSON.stringify(detailsDraftSnapshot)!==JSON.stringify(state)&&!await requestConfirmation({title:'Briefdetails übernehmen?',message:'Im Fenster „Briefdetails“ gibt es noch nicht übernommene Änderungen. Sollen sie vor dem Schließen gespeichert werden?',acceptLabel:'Übernehmen und schließen'}))return false;
    saveDetailsEditing({preventDefault(){}});
  }
  return true;
};
globalThis.studioMenuCommand = id => { if (document.querySelector('dialog[open]')) return false; const target = document.getElementById(id); target?.click(); return Boolean(target); };
let pendingExternalFiles = [];
// Bei offenem Dialog (z. B. Briefdetails) erst nach dem Schließen öffnen, damit kein Entwurf in den neuen Brief gerät.
const openExternalFileText = async text => { if (document.querySelector('dialog[open]')) { pendingExternalFiles.push(text); elements.status.textContent = "Die Datei wird geöffnet, sobald das aktuelle Fenster geschlossen ist."; return; } try { await importWorkspaceText(String(text).replace(/^\uFEFF/, '')); } catch (error) { showExportError(error, "Öffnen fehlgeschlagen"); } };
document.addEventListener('close', () => { setTimeout(() => { if (!pendingExternalFiles.length || document.querySelector('dialog[open]')) return; const next = pendingExternalFiles.shift(); void openExternalFileText(next); }, 0); }, true);
// Automatische Updates: nur ein ruhiger Hinweis, installiert wird beim Beenden.
if (globalThis.desktopBridge?.onUpdateStatus) desktopBridge.onUpdateStatus(update => { if (update?.status === 'ready') elements.status.textContent = `Update${update.version ? ' auf Version ' + update.version : ''} geladen – wird beim Beenden installiert`; });
if (globalThis.desktopBridge?.onOpenFile) { desktopBridge.onOpenFile(file => { if (file?.text) void openExternalFileText(file.text); }); void desktopBridge.pendingOpenFile().then(file => { if (file?.text) return openExternalFileText(file.text); }).catch(error => showExportError(error, "Öffnen fehlgeschlagen")); }
const carriesFiles = event => !event.target?.matches?.('input[type=file]') && [...(event.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', event => { if (carriesFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
document.addEventListener('drop', event => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  const file = event.dataTransfer.files?.[0];
  if (!file || !/\.(dinbrief|json)$/i.test(file.name)) return;
  if (file.size > ARCHIVE_LIMIT) { elements.status.textContent = "Die Datei ist zu groß (maximal 128 MB)."; return; }
  void file.text().then(openExternalFileText, error => showExportError(error, "Öffnen fehlgeschlagen"));
});
window.addEventListener('beforeunload',event=>{if(!globalThis.desktopBridge&&applicationView==='templates'&&templatesUI.dirty()){event.preventDefault();event.returnValue='';}});

function assetExportOptions() { const owner=currentUserId;return {assetResolver:ref=>assetStore.get(ref.id,owner),imageResolver:ref=>assetStore.exportImage(ref,owner)}; }
function syncAddressFields(){Object.assign(state,normalizeAddressFields(state));if(elements.senderWindowLine.value!==state.senderWindowLine)elements.senderWindowLine.value=state.senderWindowLine;setTextIfChanged(elements.previewSenderLine,state.senderWindowLine);}
function hasCurrentDocumentContent(){return hasMeaningfulDraft(state)||hasMeaningfulFiling(documents.find(item=>item.id===activeDocumentId)?.filing);}
async function pruneDocumentAssets() { await documentExtras?.whenIdle();persist();await appStorage.flush();if(!fileImportsInProgress&&!syncManager?.isBusy())await assetStore.prune(new Set([...workspaceAssetRefs(documents,letterheads),...(templatesUI?.draftAssetRefs()||[])].map(ref=>ref.id))); }
function hasDocumentExtrasForOutput() {return Boolean(state.letterhead.enabled||state.signatureImage||(state.includeAttachmentFiles&&state.attachmentFiles.length));}
async function openRenderedPdf(mode) {
  const popup=globalThis.desktopBridge?null:window.open("","_blank");
  try{
    const {createPdfBlob}=await loadPdfExporter();const blob=await createPdfBlob(state,assetExportOptions());
    if(globalThis.desktopBridge)await desktopBridge.previewPdf(new Uint8Array(await blob.arrayBuffer()));
    else if(popup){const url=URL.createObjectURL(blob);popup.location.href=url;window.setTimeout(()=>URL.revokeObjectURL(url),300000);}
    else throw new Error("Der Browser hat das Öffnen blockiert. Bitte die PDF speichern.");
    elements.status.textContent=mode==="print"?"Fertige PDF geöffnet. Bitte im PDF-Programm Drucker und Seiten wählen.":"PDF-Vorschau geöffnet";
  }catch(error){popup?.close();showExportError(error,mode==="print"?"Drucken konnte nicht vorbereitet werden":"Vorschau konnte nicht geöffnet werden");}
}

function syncEntities() {
  return [
    ...documents.map(data=>({kind:'document',data:{...data,letter:normalizeLetterData(data.id===activeDocumentId?state:data.letter),revisions:(data.revisions||[]).map(version=>({...version,letter:normalizeLetterData(version.letter)}))}})), ...senderProfiles.map(data=>({kind:'sender',data})),
    ...recipients.map(data=>({kind:'recipient',data})), ...snippets.map(data=>({kind:'snippet',data})),
    ...letterheads.map(data=>({kind:'letterhead',data})), {kind:'words',data:{id:'personal',words:personalWords}},
  ];
}

async function prepareForCloudSync({resolving=false}={}) {
  if(applicationView==='templates'&&(templatesUI.dirty()||templatesUI.isBusy()))throw new Error('Bitte die Vorlagenänderung zuerst speichern oder verwerfen.');
  const busyDialog=document.querySelector('#addressDialog[open],#addressBuilderDialog[open],#detailsDialog[open],#assistantDialog[open],#historyDialog[open],#filingDialog[open],#confirmDialog[open]');
  if(busyDialog||(!resolving&&document.getElementById('syncConflictDialog').open))throw Object.assign(new Error('Bitte die Bearbeitung im geöffneten Fenster zuerst abschließen.'),{code:'sync/busy'});
  await globalThis.studioFlush();
}

async function applySyncedEntity(kind,data,id) {
  if(kind==='document') {
    const previousActiveId=activeDocumentId;
    const existing=documents.find(item=>item.id===id);
    if(data)documents=[...documents.filter(item=>item.id!==id),structuredClone(data)];
    else if(existing)moveToTrash(existing);
    let active=documents.find(item=>item.id===activeDocumentId&&!item.deletedAt);
    if(!active){active=documents.find(item=>!item.deletedAt)||createDocument(structuredClone(initialData),'Neuer Brief');if(!documents.includes(active))documents.push(active);activeDocumentId=active.id;}
    if(id===previousActiveId||activeDocumentId!==previousActiveId){
      state=normalizeLetterData(active.letter);historySessionDocumentId='';textEditors?.resetHistory();addressTools?.reset();documentExtras?.reset();hydrateForm();
    }
    saveDocumentLibrary();updateDocumentTitle();render();renderDocumentLibrary();
  }else {
    const replace=list=>data?[...list.filter(item=>item.id!==id),structuredClone(data)]:list.filter(item=>item.id!==id);
    if(kind==='sender'){senderProfiles=replace(senderProfiles);saveCollection(SENDER_PROFILES_KEY,senderProfiles);}
    if(kind==='recipient'){recipients=replace(recipients);saveCollection(RECIPIENTS_KEY,recipients);}
    if(kind==='snippet'){snippets=replace(snippets);saveCollection(SNIPPETS_KEY,snippets);}
    if(kind==='letterhead'){letterheads=replace(letterheads);saveCollection(LETTERHEADS_KEY,letterheads);}
    if(kind==='words'){personalWords=data?.words||[];saveCollection(PERSONAL_WORDS_KEY,personalWords);spellingTools?.setPersonalWords(personalWords);}
    hydrateCollections();render();
  }
  await appStorage.flush();
}

async function copySyncedConflict(kind,data,originalId,copyId=crypto.randomUUID()) {
  const copy=structuredClone(data);copy.id=copyId;
  if(kind==='document'){copy.title=(copy.title+' – andere Fassung').slice(0,120);copy.createdAt=new Date().toISOString();}
  else copy.name=(copy.name+' – andere Fassung').slice(0,240);
  await applySyncedEntity(kind,copy,copy.id);return copy.id;
}

async function chooseSyncedConflict(kind,id,otherId,remoteDeleted) {
  if(remoteDeleted){await applySyncedEntity(kind,null,id);return;}
  const entries=syncEntities(),other=entries.find(item=>item.kind===kind&&item.data.id===otherId)?.data;
  if(!other)throw new Error('Die andere Fassung wurde inzwischen entfernt. Bitte erneut abgleichen.');
  const local=entries.find(item=>item.kind===kind&&item.data.id===id)?.data;
  const replacement={...structuredClone(other),id};
  if(kind==='document')replacement.title=local?.title||other.title.replace(/ – andere Fassung$/,'');
  else replacement.name=local?.name||other.name.replace(/ – andere Fassung$/,'');
  if(local){const kept={...structuredClone(local),id:otherId};if(kind==='document')kept.title=(local.title+' – lokale Fassung').slice(0,120);else kept.name=(local.name+' – lokale Fassung').slice(0,240);await applySyncedEntity(kind,kept,otherId);}
  await applySyncedEntity(kind,replacement,id);
}

function openSyncConflict(key,entry) {
  selectedSyncConflict=key;
  const entries=syncEntities(),local=entries.find(item=>item.kind===entry.kind&&item.data.id===entry.id)?.data,other=entries.find(item=>item.kind===entry.kind&&item.data.id===entry.conflict.otherId)?.data;
  const describe=data=>{
    if(!data)return 'Auf diesem PC entfernt.';
    if(entry.kind==='document'){
      const letter=normalizeLetterData(data.letter),f=normalizeFiling(data.filing);
      return [data.title,['Absender',letter.senderName,letter.senderStreet,letter.senderCity,letter.senderCountry,letter.senderContact].filter(Boolean).join('\n'),`Absenderzeile: ${letter.senderWindowLine}`,`Empfänger:\n${letter.recipient}`,`Betreff: ${letter.subject}`,letter.date?`Datum: ${formatDate(letter.date)}`:'',letter.salutation,letter.bodyText,letter.closing,`Schrift: ${letter.bodyFont==='serif'?'Source Serif 4':'Source Sans 3'}, ${letter.bodyFontSize} Punkt`,letter.attachments?`Anlagenliste:\n${letter.attachments}`:'',letter.attachmentFiles.length?`Dateien: ${letter.attachmentFiles.map(ref=>ref.name).join(', ')}`:'',letter.letterhead.enabled?`Briefkopf: ${letter.letterhead.title}\n${letter.letterhead.footer}`:'',letter.signatureImage?`Unterschrift als Bild: ${letter.signatureImage.name}`:'',`Gruppe: ${f.group||'Ohne Gruppe'}\nStand: ${FILING_STATUSES[f.status]}`,f.reminderDate?`Erinnerung: ${formatDate(f.reminderDate)}\n${f.reminderNote}`:''].filter(Boolean).join('\n\n');
    }
    if(entry.kind==='letterhead')return [data.name,data.letterhead.title,data.letterhead.subtitle,data.letterhead.contact,data.letterhead.footer,data.letterhead.logo?`Logo: ${data.letterhead.logo.name}`:''].filter(Boolean).join('\n\n');
    const labels={name:'Name in der Auswahl',senderName:'Name des Absenders',senderStreet:'Straße oder Postfach',senderCity:'Postleitzahl und Ort',senderCountry:'Land',senderContact:'Kontakt',senderWindowLine:'Absenderzeile',recipient:'Empfängeranschrift',customerId:'Kundennummer',contractId:'Vertragsnummer',text:'Text'};
    return Object.entries(labels).filter(([name])=>data[name]).map(([name,label])=>`${label}: ${data[name]}`).join('\n\n');
  };
  document.getElementById('syncConflictName').textContent=entry.conflict.title||'Unterschiedliche Fassungen';
  document.getElementById('syncLocalPreview').textContent=describe(local);
  document.getElementById('syncOtherPreview').textContent=entry.conflict.remoteDeleted?'Auf dem anderen PC entfernt.':describe(other);
  document.getElementById('syncKeepBoth').hidden=Boolean(entry.conflict.remoteDeleted||entry.conflict.localDeleted);
  document.getElementById('syncConflictDialog').showModal();
}

// Solange das Konto ausgeblendet ist: Briefe früher angemeldeter Konten einmalig in die lokale Ablage übernehmen.
// Die Kontodaten selbst bleiben unverändert erhalten.
const ACCOUNT_RESCUE_KEY = "din-brief-studio.accountRescue.v1";
async function rescueAccountWorkspaces() {
  try {
    const done = new Set(JSON.parse(appStorage.getItem(ACCOUNT_RESCUE_KEY) || "[]"));
    const prefix = `${LIBRARY_KEY}.account.`;
    const scopes = (appStorage.keys?.() || []).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)).filter(uid => uid && uid !== LOCAL_USER.uid && !done.has(uid));
    if (!scopes.length) return;
    let copied = 0;
    for (const uid of scopes) {
      const before = documents.length;
      await copyWorkspaceToScope(uid, LOCAL_USER.uid);
      copied += Math.max(0, documents.length - before);
      done.add(uid);
      appStorage.setItem(ACCOUNT_RESCUE_KEY, JSON.stringify([...done]));
    }
    await appStorage.flush();
    if (copied) { renderDocumentLibrary(); elements.status.textContent = `${copied} ${copied === 1 ? "Brief" : "Briefe"} aus deinem früheren Konto in die lokale Ablage übernommen`; }
  } catch {
    elements.status.textContent = "Briefe aus dem früheren Konto konnten nicht übernommen werden. Sie bleiben gespeichert.";
  }
}

async function copyWorkspaceToScope(from,to) {
  fileImportsInProgress++;
  const resumeOwner=cloudAuth?.currentUser?.uid;
  try{
  await syncManager?.pauseForAccountChange();
  await globalThis.studioFlush();
  const read=(key,fallback,scope)=>{try{return JSON.parse(appStorage.getItem(accountStorageKey(key,scope))||JSON.stringify(fallback));}catch{return structuredClone(fallback);}};
  const sourceDocuments=readLibrary(appStorage.getItem(accountStorageKey(LIBRARY_KEY,from))).filter(item=>hasMeaningfulDraft(item.letter)||hasMeaningfulFiling(item.filing)||item.revisions.length||item.deletedAt||letterAssetRefs(item.letter).length||item.letter.letterhead?.enabled),sourceHeads=normalizeLetterheads(read(LETTERHEADS_KEY,[],from));
  for(const ref of workspaceAssetRefs(sourceDocuments,sourceHeads))await assetStore.put(await assetStore.get(ref.id,from),to);
  const targetDocuments=readLibrary(appStorage.getItem(accountStorageKey(LIBRARY_KEY,to)));targetDocuments.push(...sourceDocuments.map(item=>importDocument(item)));
  appStorage.setItem(accountStorageKey(LIBRARY_KEY,to),JSON.stringify(targetDocuments));
  const addCopies=(key,source)=>{
    const target=read(key,[],to);
    for(const value of source){const plain=item=>{const copy={...item};delete copy.id;return canonicalJson(copy);};if(!target.some(item=>plain(item)===plain(value)))target.push({...structuredClone(value),id:crypto.randomUUID()});}
    appStorage.setItem(accountStorageKey(key,to),JSON.stringify(target));return target;
  };
  const senders=addCopies(SENDER_PROFILES_KEY,read(SENDER_PROFILES_KEY,[],from)),receivers=addCopies(RECIPIENTS_KEY,read(RECIPIENTS_KEY,[],from)),texts=addCopies(SNIPPETS_KEY,read(SNIPPETS_KEY,[],from)),heads=addCopies(LETTERHEADS_KEY,sourceHeads);
  const words=[...new Set([...read(PERSONAL_WORDS_KEY,[],to),...read(PERSONAL_WORDS_KEY,[],from)])];appStorage.setItem(accountStorageKey(PERSONAL_WORDS_KEY,to),JSON.stringify(words));
  if(to===currentUserId){documents=targetDocuments;senderProfiles=senders;recipients=receivers;snippets=texts;letterheads=heads;personalWords=words;spellingTools?.setPersonalWords(words);hydrateCollections();render();syncManager?.observe();}
  await appStorage.flush();
  }finally{fileImportsInProgress--;if(resumeOwner===cloudAuth?.currentUser?.uid)syncManager?.setAccount(resumeOwner);}
}

function splitLines(value) {
  return String(value || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function isObjectRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function linesToHtml(value) {
  return splitLines(value).map(escapeHtml).join("<br />");
}

function paragraphsToHtml(value) {
  return escapeHtml(value)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replaceAll("\n", "<br />").trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph}</p>`)
    .join("");
}

function formatDate(value) {
  if (!isValidIsoDate(value)) return "";
  return new Date(`${value}T12:00:00`).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function toDateInputValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function millimetersToPixels(value) {
  return (value / 25.4) * 96;
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 60);
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
