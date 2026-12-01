import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceScope,retrieveEvidence} from '../src/knowledge.mjs';
test('source scopes distinguish independent research from marketing',()=>{
 assert.equal(evidenceScope('manufacturer'),'manufacturer_claim_not_independent');
 assert.equal(evidenceScope('peer_reviewed'),'research_claim_quality_not_assessed');
 assert.equal(evidenceScope('label'),'label_information_not_efficacy');
 assert.equal(evidenceScope('regulatory'),'regulatory_statement_not_clinical_efficacy');
 assert.equal(evidenceScope('unknown'),null);
});
test('unknown source type excluded from context',async()=>{
 const db={prepare(){return {bind(){return {all:async()=>({results:[{id:'e1',source_url:'https://example.org',claim:'claim',evidence_type:'unknown'}]})}}}}};
 assert.deepEqual(await retrieveEvidence(db,[{id:'p1',revision:1}]),[]);
});
