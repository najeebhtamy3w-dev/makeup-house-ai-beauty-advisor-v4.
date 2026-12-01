import test from 'node:test';
import assert from 'node:assert/strict';
import {assessMethodology} from '../src/methodology-review.mjs';
const review=()=>Object.fromEntries(['bias','sample_size','directness','precision','consistency'].map(k=>[k,{status:'low_concern',rationale:'Reviewer observation'}]));
test('complete review remains reviewer supplied',()=>assert.equal(assessMethodology(review()).scope,'reviewer_supplied_not_independently_verified'));
test('unknown prevents clearance',()=>{const r=review();r.bias.status='unknown';assert.equal(assessMethodology(r).status,'incomplete');});
test('high concern dominates',()=>{const r=review();r.bias.status='high_concern';r.precision.status='unknown';assert.equal(assessMethodology(r).status,'high_concern');});
test('missing rationale rejected',()=>{const r=review();r.bias.rationale='';assert.equal(assessMethodology(r),null);});
