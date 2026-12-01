import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceStorage } from '../src/renderer/scripts/library/workspace-storage.js';
import { createDocument, inspectLibrary, readLibrary, parseWorkspaceArchive } from '../src/renderer/scripts/library/document-library.js';
import { readStoredLetterheads, normalizeLetterheads, LETTERHEAD_LIMIT } from '../src/renderer/scripts/library/document-assets.js';
import { normalizeFiling } from '../src/renderer/scripts/library/document-filing.js';
import { isLibraryPlaceholder } from '../src/renderer/scripts/ui/library-view.js';

const letter = subject => ({ subject, recipient: 'Firma\nStraße 1\n12345 Ort', bodyText: 'Text' });
const pdfRef = { id: 'a'.repeat(64), name: 'anlage.pdf', type: 'application/pdf', size: 10, pages: 1 };

test('an unreadable library is reported instead of silently replaced', () => {
  for (const raw of ['{"abgeschnitten', '{"kein":"array"}']) {
    const result = inspectLibrary(raw);
    assert.equal(result.unreadable, true);
    assert.deepEqual(result.documents, []);
  }
  assert.deepEqual(inspectLibrary(null), { documents: [], rejected: [], repaired: 0, unreadable: false });
});

test('single damaged letters are repaired, not dropped', () => {
  const good = createDocument(letter('Gut'));
  const badFiling = { ...createDocument(letter('Ablage kaputt')), filing: { status: ['sent'] } };
  const badRevision = { ...createDocument(letter('Fassung kaputt')), revisions: [{ id: 'x', title: 'Alt', label: 'a', savedAt: 'kein Datum', letter: {} }] };
  const duplicate = { ...good, title: 'Doppelte ID' };
  const hopeless = { id: 5, title: null };
  const result = inspectLibrary(JSON.stringify([good, badFiling, badRevision, duplicate, hopeless]));
  assert.equal(result.unreadable, false);
  assert.deepEqual(result.documents.map(item => item.title), ['Gut', 'Ablage kaputt', 'Fassung kaputt', 'Doppelte ID']);
  assert.equal(result.repaired, 3);
  assert.deepEqual(result.rejected, [hopeless]);
  assert.equal(result.documents[1].filing.status, 'draft');
  assert.deepEqual(result.documents[2].revisions, []);
  assert.equal(new Set(result.documents.map(item => item.id)).size, 4);
  // Sicherungen bleiben streng geprüft.
  assert.equal(readLibrary(JSON.stringify([good, badFiling])).length, 1);
});

test('stored letterheads are read item by item and capped without throwing', () => {
  const head = index => ({ id: `kopf-${index}`, name: `Kopf ${index}`, letterhead: { enabled: true, title: `Titel ${index}` } });
  const many = Array.from({ length: LETTERHEAD_LIMIT + 5 }, (_, index) => head(index));
  assert.throws(() => normalizeLetterheads(many));
  const result = readStoredLetterheads([...many, { id: 1 }]);
  assert.equal(result.letterheads.length, LETTERHEAD_LIMIT);
  assert.equal(result.rejected.length, 6);
  assert.deepEqual(readStoredLetterheads(undefined), { letterheads: [], rejected: [] });
});

test('filing status must be a string', () => {
  assert.throws(() => normalizeFiling({ status: ['sent'] }), /Bearbeitungsstand/);
  assert.equal(normalizeFiling({ status: 'sent', sentDate: '2026-01-02' }).sentDate, '2026-01-02');
});

test('backups may declare missing files but must not lose them silently', () => {
  const item = createDocument({ ...letter('Mit Anlage'), attachmentFiles: [pdfRef], includeAttachmentFiles: true });
  const archive = { kind: 'din-brief-workspace', schemaVersion: 4, documents: [item], senderProfiles: [], recipients: [], snippets: [], letterheads: [], assets: [] };
  assert.throws(() => parseWorkspaceArchive(JSON.stringify(archive)), /fehlen Dateien/);
  const parsed = parseWorkspaceArchive(JSON.stringify({ ...archive, missingAssets: [pdfRef.id] }));
  assert.deepEqual(parsed.missingAssets, [pdfRef.id]);
  assert.throws(() => parseWorkspaceArchive(JSON.stringify({ ...archive, missingAssets: ['kein-hash'] })), /fehlenden Dateien/);
  assert.throws(() => parseWorkspaceArchive(JSON.stringify({ ...archive, missingAssets: [], snippets: [{ id: 's', name: 'Ohne Text' }] })), /Textbausteine/);
});

test('a draft with only a salutation or closing is not treated as an empty placeholder', () => {
  const blank = createDocument({}, 'Neuer Brief');
  assert.equal(isLibraryPlaceholder(blank), true);
  assert.equal(isLibraryPlaceholder({ ...blank, letter: { salutation: 'Liebe Anna,' } }), false);
  assert.equal(isLibraryPlaceholder({ ...blank, letter: { closing: 'Viele Grüße' } }), false);
});

test('failed autosaves are retried without further edits and do not block a later flush', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fails = 2;
  const commits = [];
  const store = await createWorkspaceStorage({ loadStorage: async () => ({}), saveStorage: async value => { if (fails-- > 0) throw new Error('Datenträger voll'); commits.push(value); } }, null);
  const statuses = [];
  store.subscribe(status => statuses.push(status));
  store.setItem('din-brief-studio.test', 'wert');
  t.mock.timers.tick(80); await new Promise(resolve => setImmediate(resolve));
  assert.equal(statuses.at(-1), 'error');
  t.mock.timers.tick(1000); await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(2000); await new Promise(resolve => setImmediate(resolve));
  assert.equal(commits.length, 1);
  assert.equal(statuses.at(-1), 'saved');
  await store.flush();
});
