import test from 'node:test';
import assert from 'node:assert/strict';
import {templates,templatePresentation,templateCategories,templateGuidance} from '../src/renderer/scripts/letter/letter-templates.js';
import {findUnresolvedPlaceholders} from '../src/renderer/scripts/letter/letter-layout.js';

test('the full letter catalog has complete texts and detectable fields to fill',()=>{
  assert.equal(Object.keys(templates).length,30);
  for(const [key,letter] of Object.entries(templates)){
    assert.ok(templatePresentation[key]?.[0],key);assert.ok(templateCategories[key],key);
    for(const field of ['subject','salutation','bodyText','closing'])assert.equal(typeof letter[field],'string',key+field);
    assert.ok(findUnresolvedPlaceholders(letter).length||['dsgvo-auskunft','datenloeschung'].includes(key),key);
    assert.doesNotMatch(letter.bodyText,/Michaela Muster|Musterweg|99999/);
  }
});
test('reviewed return and direct debit templates distinguish their purpose',()=>{
  assert.doesNotMatch(templates.widerruf.bodyText,/nach Ihrer Rückmeldung|nach.*Bestätigung/);
  assert.match(templates['ruecktritt-kauf'].bodyText,/Frist.*verstrichen/);
  assert.match(templatePresentation['sepa-lastschrift'][0],/Anbieter/);
  assert.match(templatePresentation['sepa-rueckgabe'][0],/Bank/);
  assert.match(templates.kostenvoranschlag.bodyText,/noch keinen Ausführungsauftrag/);
  for(const guide of Object.values(templateGuidance))for(const [,url] of guide.links)assert.equal(new URL(url).protocol,'https:');
});
test('personal templates use the private sender perspective and separate court correspondence',()=>{
  assert.match(templates.mahnung.bodyText,/privater Anlass/);
  assert.doesNotMatch(templates.mahnung.subject+templates.mahnung.bodyText,/Rechnungsnummer|meiner Rechnung/);
  assert.match(templates.kostenvoranschlag.bodyText,/privaten Haushalt/);
  assert.match(templates['wohnung-mangel'].bodyText,/meiner Mietwohnung/);
  assert.doesNotMatch(templates['wohnung-mangel'].bodyText,/mindere.*Miete|behalte.*Miete/);
  for(const key of ['gericht-unterlagen','gericht-anschrift','gericht-sachstand']){
    assert.equal(templateCategories[key],'Gerichte');
    assert.match(templates[key].subject,/Aktenzeichen/);
    assert.match(templates[key].bodyText,/Verfahren/);
    assert.match(templateGuidance[key].note,/gewöhnliche E-Mail/);
    assert.doesNotMatch(templates[key].bodyText,/Mein Justizpostfach|gewöhnliche E-Mail|lege ich.*(Berufung|Einspruch)/);
  }
  assert.match(templateGuidance.widerspruch.note,/behördlichen Bescheid/);
  assert.match(templateGuidance['behoerde-antrag'].note,/Formular/);
  assert.match(templateGuidance['termin-verschieben'].note,/nicht für gerichtliche Ladungen/);
});
