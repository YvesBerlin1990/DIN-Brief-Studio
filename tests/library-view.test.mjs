import test from 'node:test';
import assert from 'node:assert/strict';
import {isLibraryPlaceholder} from '../src/renderer/scripts/ui/library-view.js';
import {createDocument} from '../src/renderer/scripts/library/document-library.js';
import {bodyDocumentFromText} from '../src/renderer/scripts/letter/letter-text.js';

test('only unnamed empty working drafts are hidden from the overview',()=>{
  const blank=createDocument({date:'2026-11-09'},'Neuer Brief');assert.equal(isLibraryPlaceholder(blank),true);
  assert.equal(isLibraryPlaceholder({...blank,title:'Mein neuer Brief'}),false);
  assert.equal(isLibraryPlaceholder({...blank,letter:{senderStreet:'Musterstraße 1'}}),false);
  assert.equal(isLibraryPlaceholder({...blank,letter:{contractId:'V-42'}}),false);
  assert.equal(isLibraryPlaceholder({...blank,letter:{bodyDocument:bodyDocumentFromText('Mein Brieftext')}}),false);
});

test('files, private filing details, old content and deleted drafts remain reachable',()=>{
  const blank=createDocument({},'Unbenannter Brief');
  for(const letter of [{attachmentFiles:[{name:'Beleg.pdf'}]},{signatureImage:{id:'image'}},{letterhead:{enabled:true}},{recipient:'Firma'}])assert.equal(isLibraryPlaceholder({...blank,letter}),false);
  assert.equal(isLibraryPlaceholder({...blank,filing:{...blank.filing,group:'Wohnung'}}),false);
  assert.equal(isLibraryPlaceholder({...blank,deletedAt:new Date().toISOString()}),false);
  assert.equal(isLibraryPlaceholder({...blank,revisions:[{title:'Früherer Brief',letter:{bodyText:'Text'}}]}),false);
});
