import test from 'node:test';
import assert from 'node:assert/strict';
import {fillTemplateFields,findKnownTemplateFields} from '../src/renderer/scripts/letter/template-fields.js';
import {bodyDocumentText} from '../src/renderer/scripts/letter/letter-text.js';

test('only unambiguous known reference placeholders are filled literally',()=>{
 const original={subject:'Vertrag [Vertragsnummer]',salutation:'Guten Tag [Name],',bodyText:'Kunde [Kunden-Nr.], AZ [Aktenzeichen], mein Zeichen [Unser Zeichen]. Bestellt am [Datum], Bestellung [Bestellnummer].',closing:'Viele Grüße'};
 const source={contractId:'V-$&-01',customerId:'K-12',theirReference:'AZ 3/26',ourReference:'EIGEN-7'};
 const {letter,changes}=fillTemplateFields(original,source);
 assert.equal(changes.length,4);assert.equal(letter.subject,'Vertrag V-$&-01');assert.equal(letter.salutation,original.salutation);
 assert.equal(letter.bodyText,'Kunde K-12, AZ AZ 3/26, mein Zeichen EIGEN-7. Bestellt am [Datum], Bestellung [Bestellnummer].');
 assert.equal(original.subject,'Vertrag [Vertragsnummer]');
});

test('formatting outside and across a placeholder is preserved, including lists',()=>{
 const bodyDocument={type:'doc',content:[{type:'ordered_list',attrs:{order:3},content:[{type:'list_item',content:[{type:'paragraph',content:[{type:'text',text:'Bitte ',marks:[{type:'em'}]},{type:'text',text:'[Vertrags',marks:[{type:'strong'}]},{type:'text',text:'nummer]'},{type:'text',text:' prüfen.',marks:[{type:'em'}]}]}]}]}]};
 const state={bodyDocument,bodyText:bodyDocumentText(bodyDocument),contractId:'V-42'};const before=structuredClone(state);
 const result=fillTemplateFields(state);
 assert.equal(result.letter.bodyText,'3. Bitte V-42 prüfen.');assert.equal(result.letter.bodyDocument.content[0].attrs.order,3);
 const nodes=result.letter.bodyDocument.content[0].content[0].content[0].content;
 assert.equal(nodes[1].text,'V-42');assert.deepEqual(nodes[1].marks,[{type:'strong'}]);assert.deepEqual(nodes.at(-1).marks,[{type:'em'}]);assert.deepEqual(state,before);
});

test('missing values, dates and placeholder values remain for deliberate input',()=>{
 const state={subject:'[Vertragsnummer]',bodyText:'[Aktenzeichen] [Datum] [Name] [Bestellnummer]',contractId:'[Vertragsnummer]',theirReference:''};
 assert.equal(findKnownTemplateFields(state).length,0);assert.equal(fillTemplateFields(state).letter.bodyText,state.bodyText);
});
