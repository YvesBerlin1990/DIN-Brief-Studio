import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createWorkspaceStorage } from '../src/renderer/scripts/library/workspace-storage.js';
import { accountStorageKey } from '../src/renderer/scripts/library/workspace-scope.js';
import { createDocument, inspectLibrary } from '../src/renderer/scripts/library/document-library.js';
import { readStoredLetterheads } from '../src/renderer/scripts/library/document-assets.js';

const source = await readFile(new URL('../src/renderer/app.js', import.meta.url), 'utf8');
const functionSource = (name, next) => source.slice(source.indexOf(`function ${name}(`), source.indexOf(`function ${next}(`));
const libraryKey = accountStorageKey('din-brief-studio.library.v1', 'local');

async function loadStoredLibrary(raw) {
  let persisted = raw === null ? {} : { [libraryKey]: raw };
  const appStorage = await createWorkspaceStorage({
    loadStorage: async () => ({ ...persisted }),
    saveStorage: async data => { persisted = { ...data }; },
  }, null);
  const warning = { open: false, showModal() { this.open = true; } };
  const message = { textContent: '' };
  const status = { textContent: '' };
  const context = {
    appStorage, accountStorageKey, inspectLibrary, createDocument, readStoredLetterheads,
    structuredClone, queueMicrotask,
    document: { getElementById: id => ({ storageWarningDialog: warning, storageWarningMessage: message })[id] },
    elements: { status }, documentExtras: null, textEditors: null, spellingTools: null,
    clearRecoveryNotice() {}, migrateLegacyStorage() {}, loadData: () => ({}),
    loadCollection: (_key, fallback) => fallback, defaultSnippets: () => [],
    normalizePersonalWords: value => value, normalizeLetterData: value => value,
    updateDocumentTitle() {}, hydrateForm() {}, hydrateCollections() {},
    LIBRARY_KEY: 'din-brief-studio.library.v1', ACTIVE_DOCUMENT_KEY: 'din-brief-studio.activeDocument.v1',
    LETTERHEADS_KEY: 'din-brief-studio.letterheads.v1', PERSONAL_WORDS_KEY: 'din-brief-studio.personalWords.v1',
    SENDER_PROFILES_KEY: 'din-brief-studio.senderProfiles.v1', RECIPIENTS_KEY: 'din-brief-studio.recipients.v1',
    SNIPPETS_KEY: 'din-brief-studio.snippets.v1', currentUserId: 'local', initialData: {},
  };
  // Führt den tatsächlichen Startpfad aus, einschließlich Rohdatensicherung und Speichern der leeren Ablage.
  runInNewContext(
    functionSource('loadAccountData', 'loadData') +
    functionSource('keepUnreadableData', 'saveDocumentLibrary') +
    functionSource('saveDocumentLibrary', 'updateDocumentTitle') +
    '\nloadAccountData("local");', context,
  );
  appStorage.subscribe(state => { status.textContent = state; });
  await appStorage.flush();
  return { warning, message, status, persisted };
}

test('Unlesbare Briefliste zeigt nach dem automatischen Speichern einen bestätigungspflichtigen Hinweis und bewahrt das Original', async () => {
  const raw = '{ unlesbares JSON';
  const { warning, message, status, persisted } = await loadStoredLibrary(raw);
  assert.equal(status.textContent, 'saved');
  assert.equal(warning.open, true);
  assert.match(message.textContent, /Briefliste war nicht lesbar/);
  assert.ok(Object.entries(persisted).some(([key, value]) => key.startsWith('din-brief-studio.unreadable.library.') && value === raw));
});

test('Neue und gültige Briefablagen öffnen keinen Datenwarnungsdialog', async () => {
  for (const raw of [null, JSON.stringify([createDocument({ subject: 'Fiktiver Brief' })])]) {
    const { warning } = await loadStoredLibrary(raw);
    assert.equal(warning.open, false);
  }
});
