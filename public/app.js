import {
  createUserWithEmailAndPassword,
  createAuthClient,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "./auth-client.js";
import { accountStorageKey, migrateLegacyAccountStorage } from "./account-storage.js";
import {
  estimateFlowPageCount,
  findUnresolvedPlaceholders,
  fitAddressBlock,
  fitSingleLine,
  hasMeaningfulDraft,
  isValidIsoDate,
  stripLegacyExampleContent,
} from "./letter-layout.js";

const ASSET_VERSION = "2026-07-24-15";
const AUTOSAVE_DELAY_MS = 280;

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
  min: 350,
  default: 480,
  max: 600,
};

const previewLayouts = {
  formA: {
    dateTopMm: 77,
    contentTopMm: 92,
  },
  formB: {
    dateTopMm: 85,
    contentTopMm: 98.46,
  },
};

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

const templates = {
  frei: {
    subject: "Ihr Schreiben vom ...",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit wende ich mich an Sie, weil ...\n\nBitte bestätigen Sie mir den Eingang dieses Schreibens schriftlich.\n\nFür Rückfragen stehe ich Ihnen gern zur Verfügung.",
    closing: "Mit freundlichen Grüßen",
  },
  kuendigung: {
    subject: "Kündigung meines Vertrags",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit kündige ich meinen Vertrag fristgerecht zum nächstmöglichen Zeitpunkt.\n\nBitte bestätigen Sie mir die Kündigung sowie das Vertragsende schriftlich. Sollte eine Kundennummer erforderlich sein, finden Sie diese in der Kontaktzeile.",
    closing: "Mit freundlichen Grüßen",
  },
  widerspruch: {
    subject: "Widerspruch gegen Ihren Bescheid",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit lege ich Widerspruch gegen Ihren Bescheid ein.\n\nDie Begründung reiche ich bei Bedarf gesondert nach. Bitte bestätigen Sie mir den Eingang meines Widerspruchs schriftlich.",
    closing: "Mit freundlichen Grüßen",
  },
  mahnung: {
    subject: "Zahlungserinnerung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "nach meinen Unterlagen ist die unten genannte Forderung noch offen.\n\nBitte überweisen Sie den fälligen Betrag innerhalb von 14 Tagen auf das Ihnen bekannte Konto. Falls die Zahlung bereits erfolgt ist, betrachten Sie dieses Schreiben bitte als gegenstandslos.",
    closing: "Mit freundlichen Grüßen",
  },
  bewerbung: {
    subject: "Bewerbung als ...",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "mit großem Interesse bewerbe ich mich auf die ausgeschriebene Stelle.\n\nMeine bisherigen Erfahrungen passen gut zu den genannten Anforderungen. Besonders wichtig sind mir eine zuverlässige Arbeitsweise, klare Kommunikation und die Bereitschaft, mich schnell in neue Aufgaben einzuarbeiten.\n\nÜber eine Einladung zu einem persönlichen Gespräch freue ich mich.",
    closing: "Mit freundlichen Grüßen",
  },
  widerruf: {
    subject: "Widerruf meiner Bestellung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit widerrufe ich den von mir am [Datum] geschlossenen Vertrag / die Bestellung mit der Nummer [Bestellnummer].\n\nBitte bestätigen Sie mir den Eingang dieses Widerrufs schriftlich. Bereits geleistete Zahlungen erstatten Sie bitte auf das ursprünglich verwendete Zahlungsmittel.\n\nDie Ware sende ich nach Ihrer Rückmeldung beziehungsweise gemäß Ihren Rücksendehinweisen zurück.",
    closing: "Mit freundlichen Grüßen",
  },
  reklamation: {
    subject: "Reklamation / Bitte um Nacherfüllung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "die von mir am [Datum] gekaufte Ware / Leistung weist folgenden Mangel auf:\n\n[Beschreibung des Mangels]\n\nIch bitte Sie um Nacherfüllung und um eine schriftliche Rückmeldung bis zum [Datum]. Bitte teilen Sie mir mit, wie die weitere Abwicklung erfolgt.",
    closing: "Mit freundlichen Grüßen",
  },
  "frist-lieferung": {
    subject: "Fristsetzung zur Lieferung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "die von mir am [Datum] bestellte Ware mit der Bestellnummer [Bestellnummer] wurde bisher nicht geliefert.\n\nIch bitte Sie, die Lieferung bis spätestens zum [Datum] vorzunehmen. Sollte die Lieferung innerhalb dieser Frist nicht erfolgen, behalte ich mir weitere Schritte vor.\n\nBitte bestätigen Sie mir den aktuellen Lieferstatus schriftlich.",
    closing: "Mit freundlichen Grüßen",
  },
  "ruecktritt-kauf": {
    subject: "Rücktritt vom Kaufvertrag",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit erkläre ich den Rücktritt vom Kaufvertrag über [Ware / Leistung] vom [Datum]. Grund hierfür ist:\n\n[Grund kurz beschreiben]\n\nBitte bestätigen Sie mir die Rückabwicklung schriftlich und erstatten Sie bereits geleistete Zahlungen auf das ursprünglich verwendete Zahlungsmittel.",
    closing: "Mit freundlichen Grüßen",
  },
  "unberechtigte-forderung": {
    subject: "Zurückweisung Ihrer Forderung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "ich nehme Bezug auf Ihre Forderung vom [Datum] mit dem Aktenzeichen / der Rechnungsnummer [Nummer].\n\nIch bestreite die Forderung dem Grunde und der Höhe nach. Bitte übersenden Sie mir nachvollziehbare Unterlagen, aus denen Vertragsgrundlage, Leistungszeitraum und Forderungshöhe eindeutig hervorgehen.\n\nBis zur Klärung bitte ich darum, weitere Mahn- oder Inkassomaßnahmen auszusetzen.",
    closing: "Mit freundlichen Grüßen",
  },
  "sepa-lastschrift": {
    subject: "Widerspruch gegen SEPA-Lastschrift",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit widerspreche ich der Abbuchung vom [Datum] über [Betrag] Euro unter der Mandatsreferenz / Rechnungsnummer [Nummer].\n\nBitte prüfen Sie den Vorgang und teilen Sie mir schriftlich mit, auf welcher Grundlage die Abbuchung erfolgt ist. Sollte keine Berechtigung bestehen, erstatten Sie den Betrag bitte unverzüglich.",
    closing: "Mit freundlichen Grüßen",
  },
  "dsgvo-auskunft": {
    subject: "Auskunft nach Art. 15 DSGVO",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "ich bitte um Auskunft darüber, welche personenbezogenen Daten Sie zu meiner Person verarbeiten.\n\nBitte teilen Sie mir insbesondere die Verarbeitungszwecke, die Kategorien personenbezogener Daten, mögliche Empfänger, die Speicherdauer sowie die Herkunft der Daten mit. Ich bitte außerdem um eine Kopie der gespeicherten personenbezogenen Daten.\n\nBitte senden Sie mir die Auskunft in elektronischer Form oder schriftlich an die oben genannte Adresse.",
    closing: "Mit freundlichen Grüßen",
  },
  datenloeschung: {
    subject: "Datenlöschung / Widerruf der Einwilligung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit widerrufe ich eine gegebenenfalls erteilte Einwilligung zur Verarbeitung meiner personenbezogenen Daten mit Wirkung für die Zukunft.\n\nBitte löschen Sie meine personenbezogenen Daten, soweit keine gesetzlichen Aufbewahrungspflichten oder andere vorrangige Gründe entgegenstehen. Bitte bestätigen Sie mir die Löschung beziehungsweise teilen Sie mir mit, welche Daten aus welchem Grund weiterhin gespeichert werden.",
    closing: "Mit freundlichen Grüßen",
  },
  "sonderkuendigung-tk": {
    subject: "Sonderkündigung meines Internet- / Telefonvertrags",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "aufgrund meines Umzugs zum [Datum] an die neue Adresse [neue Adresse] kann die vereinbarte Leistung nach meiner Kenntnis dort nicht beziehungsweise nicht in der vertraglich vereinbarten Form erbracht werden.\n\nHiermit kündige ich den Vertrag daher zum nächstmöglichen Zeitpunkt. Bitte bestätigen Sie mir das Vertragsende schriftlich und teilen Sie mir mit, ob weitere Unterlagen benötigt werden.",
    closing: "Mit freundlichen Grüßen",
  },
  beschwerde: {
    subject: "Beschwerde zu [Vorgang / Kundennummer]",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "ich möchte mich über folgenden Sachverhalt beschweren:\n\n[Beschreibung des Sachverhalts]\n\nBitte prüfen Sie den Vorgang und teilen Sie mir bis zum [Datum] schriftlich mit, wie Sie die Angelegenheit lösen werden. Für Rückfragen stehe ich Ihnen gern zur Verfügung.",
    closing: "Mit freundlichen Grüßen",
  },
  ratenzahlung: {
    subject: "Bitte um Ratenzahlung / Stundung",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "ich bitte um eine einvernehmliche Lösung für die offene Forderung mit der Rechnungsnummer / dem Aktenzeichen [Nummer].\n\nDerzeit kann ich den Betrag nicht vollständig auf einmal begleichen. Ich schlage daher eine Ratenzahlung in Höhe von [Betrag] Euro monatlich ab dem [Datum] vor. Alternativ bitte ich um eine Stundung bis zum [Datum].\n\nBitte bestätigen Sie mir schriftlich, ob Sie meinem Vorschlag zustimmen.",
    closing: "Mit freundlichen Grüßen",
  },
  "versicherung-schaden": {
    subject: "Meldung eines Versicherungsfalls",
    salutation: "Sehr geehrte Damen und Herren,",
    bodyText:
      "hiermit melde ich einen Versicherungsfall zu meiner Versicherung mit der Nummer [Versicherungsnummer].\n\nDer Schaden ist am [Datum] entstanden. Kurzbeschreibung:\n\n[Beschreibung des Schadens]\n\nBitte bestätigen Sie mir den Eingang der Schadenmeldung und teilen Sie mir das Aktenzeichen sowie die nächsten Schritte mit.",
    closing: "Mit freundlichen Grüßen",
  },
};

const templatePresentation = {
  frei: ["Eigener Brief", "Ohne Vorgaben frei formulieren"],
  kuendigung: ["Vertrag kündigen", "Einen laufenden Vertrag beenden"],
  widerspruch: ["Bescheid widersprechen", "Einer Entscheidung fristgerecht widersprechen"],
  mahnung: ["Zahlung erinnern", "Eine offene Zahlung freundlich anmahnen"],
  bewerbung: ["Auf Stelle bewerben", "Ein Bewerbungsanschreiben verfassen"],
  widerruf: ["Online-Kauf widerrufen", "Eine Bestellung innerhalb der Widerrufsfrist lösen"],
  reklamation: ["Mangel reklamieren", "Nachbesserung oder Ersatz verlangen"],
  "frist-lieferung": ["Lieferfrist setzen", "Eine ausstehende Lieferung verbindlich anmahnen"],
  "ruecktritt-kauf": ["Vom Kauf zurücktreten", "Die Rückabwicklung eines Kaufs erklären"],
  "unberechtigte-forderung": ["Forderung anzweifeln", "Eine unklare Rechnung oder Forderung bestreiten"],
  "sepa-lastschrift": ["Lastschrift widersprechen", "Eine Abbuchung prüfen und zurückfordern"],
  "dsgvo-auskunft": ["Datenauskunft erhalten", "Gespeicherte personenbezogene Daten anfragen"],
  datenloeschung: ["Daten löschen lassen", "Einwilligung widerrufen und Löschung verlangen"],
  "sonderkuendigung-tk": ["Internetvertrag kündigen", "Sonderkündigung bei Umzug vorbereiten"],
  beschwerde: ["Beschwerde schreiben", "Ein Problem schildern und eine Lösung erbitten"],
  ratenzahlung: ["Ratenzahlung vorschlagen", "Um Raten oder Zahlungsaufschub bitten"],
  "versicherung-schaden": ["Schaden melden", "Einen Versicherungsfall dokumentieren"],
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
  place: "",
  date: toDateInputValue(new Date()),
  verticalSpacing: standardVerticalSpacing("formB"),
  subject: "",
  salutation: "",
  bodyText: "",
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
    "previewLayoutStatus",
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
    "templateCards",
    "contextSnippets",
    "snippetContext",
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
let assistantStep = 1;
let assistantDraft = null;
let confirmResolver = null;
let detailsDraftSnapshot = null;
let currentPreviewPageCount = 1;
let renderFrameId = 0;
let reviewFrameId = 0;
let overflowFrameId = 0;
let persistTimerId = 0;
let renderedTemplateKey = "";
let renderedSnippetKey = "";
let renderedReviewChecklist = "";
let pdfExporterPromise = null;
let docxExporterPromise = null;
let pdfLibrariesPromise = null;
const senderLineBaseFontPt = 8;
const senderLineMinFontPt = 6;
const a4PageHeightMm = 297;
const previewMinZoom = 0.4;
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

fields.forEach((field) => {
  const element = elements[field];
  element.addEventListener("input", () => {
    const previousLayoutMode = state.layoutMode;
    state[field] = checkboxFields.has(field) ? element.checked : element.value;

    if (field === "template") {
      applyTemplate(element.value);
    }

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

layoutChoices.forEach((choice) => {
  choice.addEventListener("click", () => selectLayoutMode(choice.dataset.layoutChoice));
  choice.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    selectLayoutMode(state.layoutMode === "formB" ? "formA" : "formB", { focus: true });
  });
});

dialogTriggers.forEach((button) => {
  button.addEventListener("click", () => openDialog(button.dataset.openDialog));
});

dialogCloseButtons.forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog")?.close());
});

inlineEditors.forEach((editor) => {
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
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && !dialog.hasAttribute("data-no-backdrop-close")) {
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
elements.snippetSelect.addEventListener("change", hydrateSnippetEditor);
elements.insertSnippet.addEventListener("click", insertSnippet);
elements.saveSnippet.addEventListener("click", saveSnippet);
elements.deleteSnippet.addEventListener("click", deleteSnippet);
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

onAuthStateChanged(auth, (user) => {
  document.body.classList.toggle("authenticated", Boolean(user));
  document.body.classList.toggle("auth-pending", !user);
  elements.accountEmail.textContent = user?.email || "";
  elements.authMessage.textContent = "";
  if (user) {
    currentUserId = user.uid;
    loadAccountData(user.uid);
    render();
    if (welcomedUserId !== user.uid) {
      welcomedUserId = user.uid;
      window.setTimeout(openStartChoice, 0);
    }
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
});

hydrateForm();
hydrateCollections();
setupSpacingKeyboardShortcuts();
setupStageResizer();
setAuthMode(authMode);
setActiveStep(activeStep);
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

function setActiveStep(step) {
  activeStep = ["addresses", "letter", "export"].includes(step) ? step : "addresses";
  document.querySelector(".workspace")?.setAttribute("data-active-step", activeStep);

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

  if (currentUserId) updateOverflowWarning();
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

  const nextWidth = stageResizeDrag.startWidth + event.clientX - stageResizeDrag.startX;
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
    ArrowLeft: currentWidth - step,
    ArrowRight: currentWidth + step,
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
    return Number.parseFloat(localStorage.getItem(INSPECTOR_WIDTH_KEY) || "");
  } catch {
    return inspectorWidthLimits.default;
  }
}

function saveInspectorWidth(width) {
  try {
    localStorage.setItem(INSPECTOR_WIDTH_KEY, String(Math.round(constrainInspectorWidth(width))));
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
  if (!(dialog instanceof HTMLDialogElement)) return;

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
  if (authMode === "register") {
    await registerWithEmail();
    return;
  }
  await loginWithEmail();
}

async function loginWithEmail() {
  await runAuthAction(async () => {
    await signInWithEmailAndPassword(auth, elements.authEmail.value.trim(), elements.authPassword.value);
  }, "Anmeldung fehlgeschlagen");
}

async function registerWithEmail() {
  if (elements.authPassword.value !== elements.authPasswordConfirm.value) {
    elements.authMessage.textContent = "Die Passwörter stimmen nicht überein.";
    return;
  }
  await runAuthAction(async () => {
    await createUserWithEmailAndPassword(auth, elements.authEmail.value.trim(), elements.authPassword.value);
  }, "Registrierung fehlgeschlagen");
}

async function logout() {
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
  migrateLegacyStorage(userId);
  state = loadData(userId);
  senderProfiles = loadCollection(SENDER_PROFILES_KEY, [], userId);
  recipients = loadCollection(RECIPIENTS_KEY, [], userId);
  snippets = loadCollection(SNIPPETS_KEY, defaultSnippets(), userId);
  hydrateForm();
  hydrateCollections();
}

function loadData(userId) {
  try {
    const stored = localStorage.getItem(accountStorageKey(STORAGE_KEY, userId));
    return stored ? normalizeLetterData(JSON.parse(stored)) : structuredClone(initialData);
  } catch {
    return structuredClone(initialData);
  }
}

function loadCollection(key, fallback, userId = currentUserId) {
  try {
    if (!userId) return structuredClone(fallback);
    const stored = localStorage.getItem(accountStorageKey(key, userId));
    const parsed = stored ? JSON.parse(stored) : fallback;
    return normalizeCollection(parsed, fallback);
  } catch {
    return structuredClone(fallback);
  }
}

function saveCollection(key, value) {
  try {
    if (!currentUserId) return;
    localStorage.setItem(accountStorageKey(key, currentUserId), JSON.stringify(value));
  } catch {
    elements.status.textContent = "Speichern im Browser nicht möglich";
  }
}

function migrateLegacyStorage(userId) {
  try {
    migrateLegacyAccountStorage(localStorage, userId, {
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
}

function hydrateCollections() {
  hydrateSelect(elements.senderProfile, senderProfiles, "Profil auswählen");
  hydrateSelect(elements.recipientEntry, recipients, "Empfänger auswählen");
  hydrateSelect(elements.snippetSelect, snippets, "Baustein auswählen");
  hydrateSnippetEditor();
}

function hydrateSelect(select, items, placeholder) {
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
      option.textContent = item.name;
      select.appendChild(option);
    });
}

function applyTemplate(templateKey) {
  const template = templates[templateKey];
  if (!template) return;

  Object.assign(state, template);
  ["subject", "salutation", "bodyText", "closing"].forEach((field) => {
    elements[field].value = state[field];
  });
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

function renderTemplateCards() {
  if (!elements.templateCards) return;
  if (renderedTemplateKey === state.template && elements.templateCards.childElementCount) return;
  elements.templateCards.innerHTML = Object.entries(templatePresentation)
    .map(([key, [title, description]]) => `<button class="template-card${state.template === key ? " selected" : ""}" type="button" data-template-card="${key}" aria-pressed="${state.template === key}"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(description)}</span></button>`)
    .join("");
  elements.templateCards.querySelectorAll("[data-template-card]").forEach((button) => {
    button.addEventListener("click", () => selectTemplateCard(button.dataset.templateCard));
  });
  renderedTemplateKey = state.template;
}

function selectTemplateCard(templateKey) {
  if (!templates[templateKey]) return;
  state.template = templateKey;
  elements.template.value = templateKey;
  applyTemplate(templateKey);
  persist();
  render();
  elements.status.textContent = "Vorlage übernommen";
}

function renderContextSnippets() {
  if (!elements.contextSnippets) return;
  if (renderedSnippetKey === state.template && elements.contextSnippets.childElementCount) return;
  const suggestions = [...(contextualSnippets[state.template] || []), ...contextualSnippets.default];
  elements.contextSnippets.innerHTML = suggestions
    .map(([name, snippet], index) => `<button class="context-snippet" type="button" data-context-snippet="${index}"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(snippet)}</span></button>`)
    .join("");
  elements.contextSnippets.querySelectorAll("[data-context-snippet]").forEach((button) => {
    button.addEventListener("click", () => insertSuggestedSnippet(suggestions[Number(button.dataset.contextSnippet)]?.[1] || ""));
  });
  renderedSnippetKey = state.template;
}

function insertSuggestedSnippet(text) {
  if (!text) return;
  const currentText = state.bodyText.trimEnd();
  state.bodyText = currentText ? `${currentText}\n\n${text}` : text;
  elements.bodyText.value = state.bodyText;
  persist();
  render();
  elements.status.textContent = "Textidee eingefügt";
}

function updateStateFromInlineEditor(editor) {
  const field = editor.dataset.inlineField;
  if (!field || !(field in state)) return;
  const value = inlineEditorText(editor);
  state[field] = value;
  if (elements[field]) elements[field].value = value;
  schedulePersist();
  scheduleReview();
}

function inlineEditorText(editor) {
  return String(editor.innerText || editor.textContent || "")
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
    localStorage.setItem(accountStorageKey(STORAGE_KEY, currentUserId), JSON.stringify(cleanState));
    elements.status.textContent = "Automatisch gespeichert";
  } catch {
    elements.status.textContent = "Speichern im Browser nicht möglich";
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
  elements.letterPage.classList.toggle("form-a", state.layoutMode === "formA");
  elements.letterPage.classList.toggle("form-b", state.layoutMode !== "formA");
  elements.letterPage.classList.toggle("marks-on", state.showMarks);
  elements.letterPage.classList.toggle("punch-on", state.showPunch);
  applyVerticalSpacingToPreview();
  updateSpacingControls();
  updateLayoutChoices();

  setTextIfChanged(elements.previewSenderLine, senderWindowLine());
  elements.previewSenderLine.title = elements.previewSenderLine.textContent;
  fitSenderLine();
  setHtmlIfChanged(elements.previewRecipient, linesToHtml(state.recipient));
  const hasInformationBlock = hasInformationBlockData();
  const dateLine = standardDateLine();
  setTextIfChanged(elements.previewDateLine, dateLine);
  elements.previewDateLine.hidden = !dateLine;
  setHtmlIfChanged(elements.previewInfoBlock, hasInformationBlock ? informationBlockToHtml() : "");
  elements.previewInfoBlock.hidden = !hasInformationBlock;
  setTextIfChanged(elements.previewSubject, state.subject);
  setTextIfChanged(elements.previewSalutation, state.salutation);
  setHtmlIfChanged(elements.previewBody, paragraphsToHtml(state.bodyText));
  setTextIfChanged(elements.previewClosing, state.closing);
  setTextIfChanged(elements.previewSignature, state.senderName);
  setHtmlIfChanged(elements.previewAttachments, attachmentsToHtml());
  updateCheckStatus();
  updatePlausibilityHints();
  renderTemplateCards();
  renderContextSnippets();
  updateOverflowWarning();
}

function updateCheckStatus() {
  const checks = buildReviewChecks();
  const goodCount = checks.filter((check) => check.status === "good").length;
  const warningCount = checks.filter((check) => check.status === "warn").length;
  const errorCount = checks.filter((check) => check.status === "bad").length;
  const scoreStatus = errorCount > 0 ? "bad" : warningCount > 0 ? "warn" : "good";
  const envelopeCheck = checks.find((check) => check.key === "envelope");

  setTextIfChanged(elements.reviewScore, `Briefprüfung: ${goodCount} von ${checks.length}`);
  elements.reviewScore.className = `review-score ${scoreStatus}`;
  setTextIfChanged(
    elements.reviewSummary,
    errorCount > 0
      ? `${errorCount} Problem${errorCount === 1 ? "" : "e"} vor Export oder Druck prüfen.`
      : warningCount > 0
        ? `${warningCount} Hinweis${warningCount === 1 ? "" : "e"} vor dem Export prüfen.`
        : "Alle wesentlichen Prüfpunkte sind erfüllt.",
  );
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
  setTextIfChanged(elements.reviewDetailsLabel, `${checks.length} Prüfpunkte anzeigen`);
  if (errorCount > 0 || warningCount > 0) {
    elements.reviewDetails.open = true;
    elements.reviewDetails.dataset.autoOpened = "true";
  } else if (elements.reviewDetails.dataset.autoOpened === "true") {
    elements.reviewDetails.open = false;
    delete elements.reviewDetails.dataset.autoOpened;
  }

  const envelopeLabel = envelopeCheck?.shortLabel || "Anschrift prüfen";
  setCheckItem(elements.previewEnvelopeStatus, envelopeLabel, envelopeCheck?.status || "bad");
  elements.previewEnvelopeStatus.title = envelopeCheck?.label || "Fensterumschlagstatus wird geprüft";
  elements.previewEnvelopeStatus.setAttribute(
    "aria-label",
    `Fensterumschlag: ${envelopeLabel}. ${envelopeCheck?.label || "Status wird geprüft"}`,
  );
  updateLayoutStatus();

  const exportBlocked = checks.some((check) => check.status === "bad");
  [elements.savePdf, elements.saveWord, elements.printLetter, elements.openPreview].forEach((button) => {
    button.disabled = exportBlocked;
    button.title = exportBlocked ? "Bitte zuerst die rot markierten Prüfpunkte lösen." : "";
  });
}

function updatePlausibilityHints() {
  const missingSenderAddress = !state.senderStreet.trim() || !state.senderCity.trim();
  elements.recipientPlausibility.hidden = !missingSenderAddress;
  elements.recipientPlausibility.textContent = missingSenderAddress ? "Absenderadresse ergänzen – Straße sowie PLZ und Ort fehlen noch." : "";

  const unresolved = findUnresolvedPlaceholders(state);
  elements.deadlinePlausibility.hidden = unresolved.length === 0;
  elements.deadlinePlausibility.textContent = unresolved.length
    ? `Noch ${unresolved.length} offene${unresolved.length === 1 ? "r" : ""} Platzhalter: ${[...new Set(unresolved.map((item) => item.value))].slice(0, 3).join(", ")}`
    : "";

  const showRegisteredMailHint = registeredMailTemplates.has(state.template);
  elements.registeredMailHint.hidden = !showRegisteredMailHint;
  elements.registeredMailHint.textContent = showRegisteredMailHint
    ? "Versandhinweis: Wenn du später einen Zustellnachweis brauchst, kann eine nachweisbare Versandart sinnvoll sein."
    : "";
}

function buildReviewChecks() {
  const hasRecipient = splitLines(state.recipient).length > 0;
  const addressFit = fitAddressBlock(state.recipient);
  const recipientDomFits =
    !elements.previewRecipient.clientHeight ||
    (elements.previewRecipient.scrollHeight <= elements.previewRecipient.clientHeight + 1 &&
      elements.previewRecipient.scrollWidth <= elements.previewRecipient.clientWidth + 1);
  const recipientFitsWindow = hasRecipient && addressFit.fits && recipientDomFits;
  const hasSenderWindowLine = Boolean(senderWindowLine().trim());
  const senderFit = fitSingleLine(senderWindowLine());
  const senderDomFits =
    !elements.previewSenderLine.clientWidth || elements.previewSenderLine.scrollWidth <= elements.previewSenderLine.clientWidth + 1;
  const hasSubject = Boolean(state.subject.trim());
  const hasSalutation = Boolean(state.salutation.trim());
  const hasBodyText = Boolean(state.bodyText.trim());
  const hasClosing = Boolean(state.closing.trim());
  const hasSignature = Boolean(state.senderName.trim());
  const dateValid = !state.date || isValidIsoDate(state.date);
  const placeholders = findUnresolvedPlaceholders(state);
  const envelopeStatus =
    !hasRecipient || !recipientFitsWindow
      ? "bad"
      : state.layoutMode !== "formB"
        ? "warn"
        : "good";
  const senderStatus = hasSenderWindowLine && senderFit.fits && senderDomFits ? "good" : "bad";
  const pageCount = Math.max(currentPreviewPageCount, estimateFlowPageCount(state));

  return [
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
      label: hasSignature ? "Signatur vorhanden" : "Signatur fehlt",
    },
    {
      key: "envelope",
      status: envelopeStatus,
      shortLabel:
        !hasRecipient
          ? "Anschrift fehlt"
          : envelopeStatus === "good"
            ? "Fenster passt"
            : envelopeStatus === "warn"
              ? "Nicht fürs Fenster"
              : "Anschrift zu lang",
      label:
        !hasRecipient
          ? "Fensterprüfung nicht möglich – Empfängeradresse fehlt"
          : envelopeStatus === "good"
            ? "Fensterumschlag geeignet"
            : envelopeStatus === "warn"
              ? "Form A ist nicht für Fensterumschläge optimiert"
              : "Empfängeranschrift ist im Anschriftfeld zu lang",
    },
    {
      key: "date",
      status: !dateValid ? "bad" : state.date ? "good" : "warn",
      label: !dateValid ? "Briefdatum ist ungültig" : state.date ? "Briefdatum ist gültig" : "Briefdatum fehlt",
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
      status: state.showMarks ? "good" : "warn",
      label: state.showMarks ? "Faltmarken aktiv" : "Faltmarken deaktiviert",
    },
    {
      key: "punch",
      status: state.showPunch ? "good" : "warn",
      label: state.showPunch ? "Lochmarke aktiv" : "Lochmarke deaktiviert",
    },
  ];
}

function updateLayoutStatus() {
  const isFormB = state.layoutMode !== "formA";
  const formName = isFormB ? "Form B" : "Form A";
  const description = isFormB
    ? "DIN 5008 Form B – für Fensterumschläge vorgesehen"
    : "DIN 5008 Form A – mehr Schreibraum, nicht für Fensterumschläge optimiert";
  const code = elements.previewLayoutStatus.querySelector(".layout-signal-code");
  const text = elements.previewLayoutStatus.querySelector(".layout-signal-text");

  elements.previewLayoutStatus.classList.toggle("form-a", !isFormB);
  elements.previewLayoutStatus.classList.toggle("form-b", isFormB);
  elements.previewLayoutStatus.title = description;
  elements.previewLayoutStatus.setAttribute("aria-label", `Briefbogen: ${formName} nach DIN 5008`);
  if (code) code.textContent = isFormB ? "B" : "A";
  if (text) text.textContent = formName;
}

function setCheckItem(element, text, status) {
  if (!element) return;
  element.textContent = text;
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
    const bottomMm = previewContentBottomMm();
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

  elements.letterContent.style.top = `${contentTopMm}mm`;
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

function normalizeVerticalSpacing(value, layoutMode) {
  const source = isObjectRecord(value) ? value : {};
  const fallback = standardVerticalSpacing(layoutMode);
  return Object.fromEntries(
    spacingKeys.map((key) => {
      const [min, max] = spacingLimits[key];
      const parsed = Number.parseFloat(String(source[key] ?? fallback[key]).replace(",", "."));
      const nextValue = Number.isFinite(parsed) ? parsed : fallback[key];
      return [key, roundMm(clamp(nextValue, min, max))];
    }),
  );
}

function standardVerticalSpacing(layoutMode) {
  const layout = previewLayouts[layoutMode] || previewLayouts.formB;
  return {
    dateSubject: roundMm(layout.contentTopMm - layout.dateTopMm - 5),
    subjectSalutation: 8,
    salutationBody: 4.2,
    bodyClosing: 11.2,
    closingSignature: 22,
  };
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

function informationBlockToHtml() {
  const contactLines = senderPlainLines().map(
    (line) => `<p class="info-line info-line-contact"><strong>${escapeHtml(line)}</strong></p>`,
  );
  const referenceRows = informationBlockRows().map(
    ([label, value]) => `<p class="info-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></p>`,
  );

  return [...contactLines, ...referenceRows].join("");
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
  return senderPlainLines().length > 0 || hasReferenceData();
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
  if (overflowFrameId) window.cancelAnimationFrame(overflowFrameId);
  overflowFrameId = window.requestAnimationFrame(() => {
    overflowFrameId = 0;
    const pageRect = elements.letterPage.getBoundingClientRect();
    const checkedElements = [
      elements.previewAttachments,
      elements.previewSignature,
      elements.previewClosing,
      elements.previewBody,
      elements.previewSubject,
      elements.letterContent,
    ];
    const contentBottom = checkedElements.reduce((bottom, element) => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 ? Math.max(bottom, rect.bottom - pageRect.top) : bottom;
    }, 0);
    const currentZoom = previewZoom();
    const pageHeight = millimetersToPixels(a4PageHeightMm);
    const unscaledContentBottom = contentBottom / currentZoom;
    const pageCount = Math.max(
      1,
      estimateFlowPageCount(state),
      Math.ceil((unscaledContentBottom + 8 / currentZoom) / pageHeight),
    );
    const pageCountChanged = currentPreviewPageCount !== pageCount;
    currentPreviewPageCount = pageCount;
    if (pageCountChanged || !elements.previewPageGuides.childElementCount) {
      updatePageGuides(pageCount);
    }
    fitPreviewPages(pageCount);
    if (pageCountChanged) updateCheckStatus();

    if (pageCount > 1) {
      elements.status.textContent = `${pageCount} A4-Seiten in der Vorschau`;
    } else if (elements.status.textContent.includes("A4-Seiten")) {
      elements.status.textContent = "Automatisch gespeichert";
    }
    elements.status.classList.toggle("warning", pageCount > 1);
  });
}

function previewZoom() {
  const zoom = Number.parseFloat(getComputedStyle(elements.letterPage).zoom || "1") || 1;
  return zoom;
}

function fitPreviewPages(pageCount) {
  const previewArea = elements.letterPage.closest(".preview-area");
  const previewBar = previewArea?.querySelector(".preview-bar");
  const areaRect = previewArea?.getBoundingClientRect();
  const previewBarHeight = previewBar?.getBoundingClientRect().height || previewBar?.clientHeight || 0;
  const areaWidth = areaRect?.width || previewArea?.clientWidth || window.innerWidth;
  const areaHeight = areaRect?.height || previewArea?.clientHeight || window.innerHeight;
  const viewportRoom = areaRect ? window.innerHeight - areaRect.top - previewViewportPaddingPx : window.innerHeight;
  const usableHeight = viewportRoom > 0 ? Math.min(areaHeight, viewportRoom) : areaHeight;
  const availableWidth = Math.max(320, areaWidth - previewViewportPaddingPx * 2);
  const availableHeight = Math.max(320, usableHeight - previewBarHeight - previewChromeGapPx);
  const pageWidth = millimetersToPixels(210);
  const pageStackHeight = millimetersToPixels(a4PageHeightMm * pageCount);
  const fittedZoom = Math.min(availableWidth / pageWidth, availableHeight / pageStackHeight);
  const clampedZoom = Math.max(previewMinZoom, fittedZoom);
  elements.letterPage.style.zoom = clampedZoom.toFixed(3);
}

function updatePageGuides(pageCount) {
  elements.letterPage.style.minHeight = `${a4PageHeightMm * pageCount}mm`;
  elements.previewPageGuides.innerHTML = "";

  for (let page = 1; page <= pageCount; page += 1) {
    const pageFrame = document.createElement("div");
    pageFrame.className = "page-frame";
    pageFrame.style.top = `${a4PageHeightMm * (page - 1)}mm`;
    pageFrame.innerHTML = page > 1 ? `<span>Seite ${page}</span>` : "";
    elements.previewPageGuides.appendChild(pageFrame);
  }

  for (let page = 2; page <= pageCount; page += 1) {
    const breakLine = document.createElement("div");
    breakLine.className = "page-break-guide";
    breakLine.style.top = `${a4PageHeightMm * (page - 1)}mm`;
    breakLine.innerHTML = `<span>Seitenumbruch</span>`;
    elements.previewPageGuides.appendChild(breakLine);
  }
}

function copyLetterText() {
  const text = buildPlainTextLetter();
  navigator.clipboard
    .writeText(text)
    .then(() => {
      elements.status.textContent = "Brieftext kopiert";
    })
    .catch(() => {
      elements.status.textContent = "Brieftext konnte nicht kopiert werden";
    });
}

function shareByEmail() {
  const subject = state.subject || "Brief";
  const body = buildPlainTextLetter();
  window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  elements.status.textContent = "E-Mail-Entwurf geöffnet";
}

function shareByWhatsapp() {
  const text = buildPlainTextLetter();
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "dinBriefWhatsapp", "noopener,noreferrer");
  elements.status.textContent = "WhatsApp geöffnet";
}

function openA4Preview() {
  render();
  if (!ensureExportReady()) return;
  const previewWindow = window.open("", "dinBriefA4Preview", "popup=yes,width=980,height=1200");
  if (!previewWindow) {
    elements.status.textContent = "Vorschau wurde vom Browser blockiert";
    return;
  }

  const page = elements.letterPage.cloneNode(true);
  page.querySelectorAll("[contenteditable]").forEach((editor) => {
    editor.removeAttribute("contenteditable");
    editor.removeAttribute("role");
    editor.removeAttribute("aria-multiline");
    editor.classList.remove("inline-editable");
  });
  const stylesheetUrl = new URL(`styles.css?v=${ASSET_VERSION}`, window.location.href).href;
  previewWindow.document.open();
  previewWindow.document.write(`<!doctype html>
<html lang="de">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(buildPdfFilename())}</title>
    <link rel="stylesheet" href="${stylesheetUrl}" />
  </head>
  <body class="preview-window">
    ${page.outerHTML}
  </body>
</html>`);
  previewWindow.document.close();
  previewWindow.focus();
  elements.status.textContent = "Vorschau geöffnet";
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
        reject(new Error("Export-Bibliothek konnte nicht initialisiert werden"));
      }
    });
    script.addEventListener("error", () => reject(new Error("Export-Bibliothek konnte nicht geladen werden")));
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
    const blob = await createPdfBlob(state);
    downloadBlob(blob, filename);
    elements.status.textContent = "PDF-Datei gespeichert";
  } catch (error) {
    showExportError(error, "PDF konnte nicht erstellt werden");
  } finally {
    setExportBusy(elements.savePdf, false, "Brief als PDF herunterladen");
    updateCheckStatus();
  }
}

async function saveDocxDocument() {
  render();
  if (!ensureExportReady()) return;
  const filename = `${buildPdfFilename()}.docx`;
  setExportBusy(elements.saveWord, true, "Wird erstellt …");
  try {
    const { createDocxBlob } = await loadDocxExporter();
    const blob = createDocxBlob(state);
    downloadBlob(blob, filename);
    elements.status.textContent = "DOCX-Dokument gespeichert";
  } catch (error) {
    showExportError(error, "DOCX konnte nicht erstellt werden");
  } finally {
    setExportBusy(elements.saveWord, false, "DOCX");
    updateCheckStatus();
  }
}

function ensureExportReady() {
  const blockingChecks = buildReviewChecks().filter((check) => check.status === "bad");
  if (!blockingChecks.length) return true;
  setActiveStep("export");
  elements.status.textContent = `Export blockiert: ${blockingChecks[0].label}`;
  elements.reviewScore.focus?.();
  return false;
}

function setExportBusy(button, busy, label) {
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
  button.textContent = label;
}

function showExportError(error, fallback) {
  const message = error instanceof Error && error.message ? error.message : fallback;
  elements.status.textContent = message;
  setActiveStep("export");
}

function saveProjectFile() {
  const payload = {
    schemaVersion: 1,
    app: "DIN-Brief Studio",
    savedAt: new Date().toISOString(),
    letter: Object.fromEntries(Object.entries(state).filter(([key]) => key !== "signatureData")),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  downloadBlob(blob, `${buildPdfFilename()}.dinbrief.json`);
  elements.status.textContent = "Briefdatei gespeichert";
}

function loadProjectFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    elements.status.textContent = "Briefdatei ist zu groß (maximal 2 MB)";
    elements.loadProject.value = "";
    return;
  }

  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      if (!isObjectRecord(parsed) || (parsed.schemaVersion && parsed.schemaVersion !== 1)) {
        throw new Error("Unbekanntes Dateiformat");
      }
      const letter = parsed.letter || parsed;
      if (!isObjectRecord(letter)) throw new Error("Briefdaten fehlen");
      Object.assign(state, normalizeLetterData(letter));
      hydrateForm();
      persist();
      render();
      elements.status.textContent = "Briefdatei geladen";
    } catch {
      elements.status.textContent = "Briefdatei konnte nicht geladen werden";
    } finally {
      elements.loadProject.value = "";
    }
  });
  reader.readAsText(file);
}

function saveSenderProfile() {
  const name = state.senderProfileName.trim() || state.senderName.trim() || "Absenderprofil";
  const item = {
    id: elements.senderProfile.value || stableId(name),
    name,
    senderName: state.senderName,
    senderWindowLine: state.senderWindowLine,
    senderStreet: state.senderStreet,
    senderCity: state.senderCity,
    senderContact: state.senderContact,
  };
  senderProfiles = upsertById(senderProfiles, item);
  saveCollection(SENDER_PROFILES_KEY, senderProfiles);
  hydrateCollections();
  elements.senderProfile.value = item.id;
  elements.status.textContent = "Absenderprofil gespeichert";
}

function applySenderProfile() {
  const item = senderProfiles.find((profile) => profile.id === elements.senderProfile.value);
  if (!item) return;

  ["senderName", "senderWindowLine", "senderStreet", "senderCity", "senderContact"].forEach((field) => {
    state[field] = item[field] || "";
    elements[field].value = state[field];
  });
  state.senderProfileName = item.name;
  elements.senderProfileName.value = item.name;
  persist();
  render();
}

async function deleteSenderProfile() {
  const id = elements.senderProfile.value;
  if (!id) return;
  const item = senderProfiles.find((profile) => profile.id === id);
  const confirmed = await requestConfirmation({
    title: "Absenderprofil löschen?",
    message: `Das Profil „${item?.name || "Absenderprofil"}“ wird dauerhaft aus diesem Konto entfernt.`,
    acceptLabel: "Profil löschen",
  });
  if (!confirmed) return;
  senderProfiles = senderProfiles.filter((profile) => profile.id !== id);
  saveCollection(SENDER_PROFILES_KEY, senderProfiles);
  hydrateCollections();
  elements.status.textContent = "Absenderprofil gelöscht";
}

function saveRecipientEntry() {
  const firstRecipientLine = splitLines(state.recipient)[0] || "Empfänger";
  const name = state.recipientEntryName.trim() || firstRecipientLine;
  const item = {
    id: elements.recipientEntry.value || stableId(name),
    name,
    recipient: state.recipient,
    customerId: state.customerId,
    contractId: state.contractId,
    theirReference: state.theirReference,
    ourReference: state.ourReference,
  };
  recipients = upsertById(recipients, item);
  saveCollection(RECIPIENTS_KEY, recipients);
  hydrateCollections();
  elements.recipientEntry.value = item.id;
  elements.status.textContent = "Empfänger gespeichert";
}

function applyRecipientEntry() {
  const item = recipients.find((recipient) => recipient.id === elements.recipientEntry.value);
  if (!item) return;

  ["recipient", "customerId", "contractId", "theirReference", "ourReference"].forEach((field) => {
    state[field] = item[field] || "";
    elements[field].value = state[field];
  });
  state.recipientEntryName = item.name;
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
    message: `Der Eintrag „${item?.name || "Empfänger"}“ wird dauerhaft aus diesem Konto entfernt.`,
    acceptLabel: "Empfänger löschen",
  });
  if (!confirmed) return;
  recipients = recipients.filter((recipient) => recipient.id !== id);
  saveCollection(RECIPIENTS_KEY, recipients);
  hydrateCollections();
  elements.status.textContent = "Empfänger gelöscht";
}

function hydrateSnippetEditor() {
  const item = snippets.find((snippet) => snippet.id === elements.snippetSelect.value);
  elements.snippetName.value = item?.name || "";
  elements.snippetText.value = item?.text || "";
}

function insertSnippet() {
  const text = elements.snippetText.value.trim();
  if (!text) return;
  const currentText = elements.bodyText.value.trimEnd();
  state.bodyText = currentText ? `${currentText}\n\n${text}` : text;
  elements.bodyText.value = state.bodyText;
  persist();
  render();
  elements.status.textContent = "Textbaustein eingefügt";
}

function saveSnippet() {
  const name = elements.snippetName.value.trim() || "Textbaustein";
  const text = elements.snippetText.value.trim();
  if (!text) return;
  const item = { id: elements.snippetSelect.value || stableId(name), name, text };
  snippets = upsertById(snippets, item);
  saveCollection(SNIPPETS_KEY, snippets);
  hydrateCollections();
  elements.snippetSelect.value = item.id;
  hydrateSnippetEditor();
  elements.status.textContent = "Textbaustein gespeichert";
}

async function deleteSnippet() {
  const id = elements.snippetSelect.value;
  if (!id) return;
  const item = snippets.find((snippet) => snippet.id === id);
  const confirmed = await requestConfirmation({
    title: "Textbaustein löschen?",
    message: `Der Baustein „${item?.name || "Textbaustein"}“ wird dauerhaft aus diesem Konto entfernt.`,
    acceptLabel: "Baustein löschen",
  });
  if (!confirmed) return;
  snippets = snippets.filter((snippet) => snippet.id !== id);
  saveCollection(SNIPPETS_KEY, snippets);
  hydrateCollections();
  elements.status.textContent = "Textbaustein gelöscht";
}

function openPdfDialog(mode = "pdf") {
  render();
  if (!ensureExportReady()) return;
  document.title = buildPdfFilename();
  elements.status.textContent = mode === "pdf" ? "PDF-Dialog geöffnet" : "Druckdialog geöffnet";
  window.print();
}

async function resetLetter() {
  const confirmed = await requestConfirmation({
    title: "Neuen Brief beginnen?",
    message: "Der aktuell gespeicherte Brief wird durch einen leeren Brief ersetzt. Profile und Adressbuch bleiben erhalten.",
    acceptLabel: "Brief leeren",
  });
  if (!confirmed) return;
  replaceWithBlankLetter();
  document.getElementById("fileDialog")?.close();
  openStartChoice();
}

function openStartChoice() {
  if (!currentUserId || elements.startDialog.open || elements.assistantDialog.open) return;
  elements.continueDraft.hidden = !hasMeaningfulDraft(state);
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
  state = structuredClone(initialData);
  state.date = toDateInputValue(new Date());
  state.verticalSpacing = standardVerticalSpacing(state.layoutMode);
  hydrateForm();
  persist();
  render();
}

function beginAssistant() {
  if (!currentUserId) return;
  if (elements.startDialog.open) elements.startDialog.close();

  hydrateSelect(elements.assistantSenderProfile, senderProfiles, "Ohne gespeichertes Profil");
  hydrateSelect(elements.assistantRecipientEntry, recipients, "Ohne gespeicherten Empfänger");
  elements.assistantTemplate.value = "frei";
  elements.assistantLayout.value = "formB";
  elements.assistantSenderProfile.value = "";
  elements.assistantRecipientEntry.value = "";
  elements.assistantSenderName.value = state.senderName || "";
  elements.assistantSenderStreet.value = state.senderStreet || "";
  elements.assistantSenderCity.value = state.senderCity || "";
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
  if (!hasMeaningfulDraft(state)) {
    window.setTimeout(openStartChoice, 0);
  }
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
  const signature = elements.assistantSignature.value.trim() || splitLines(senderName)[0] || senderName;
  const senderWindow = [splitLines(senderName)[0], elements.assistantSenderStreet.value.trim(), elements.assistantSenderCity.value.trim()]
    .filter(Boolean)
    .join(" · ");
  const bodyParts = [
    elements.assistantSituation.value.trim(),
    elements.assistantRequest.value.trim(),
    elements.assistantDeadline.value ? `Ich bitte um Erledigung bis zum ${formatDate(elements.assistantDeadline.value)}.` : "",
    elements.assistantNotes.value.trim(),
    elements.assistantConfirmation.value === "written"
      ? "Bitte bestätigen Sie mir den Eingang und die weitere Bearbeitung dieses Schreibens schriftlich."
      : "",
  ].filter(Boolean);

  return {
    layoutMode: elements.assistantLayout.value === "formA" ? "formA" : "formB",
    template: templates[elements.assistantTemplate.value] ? elements.assistantTemplate.value : "frei",
    showMarks: elements.assistantMarks.checked,
    showPunch: elements.assistantPunch.checked,
    senderProfileName: "",
    senderName: signature,
    senderWindowLine: senderWindow,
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
      <div><dt>Umfang</dt><dd>${pageCount} A4-Seite${pageCount === 1 ? "" : "n"}</dd></div>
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

  state = normalizeLetterData(assistantDraft);
  hydrateForm();
  persist();
  render();
  elements.assistantDialog.close();
  assistantDraft = null;
  setActiveStep("letter");
  elements.status.textContent = "Assistenten-Entwurf übernommen – du kannst ihn jetzt weiterbearbeiten";
  elements.subject.focus();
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
  elements.connectionStatus.textContent = offline ? "Offline – Bearbeiten möglich, Anmeldung und neue Registrierung benötigen Internet" : "";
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
  return [state.senderStreet, state.senderCity, state.senderContact].filter(Boolean);
}

function senderWindowLine() {
  return state.senderWindowLine || [state.senderName, state.senderStreet, state.senderCity].filter(Boolean).join(" · ");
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
      text: "Bitte erledigen Sie die Angelegenheit bis spätestens zum ...",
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

function downloadBlob(blob, filename) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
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
