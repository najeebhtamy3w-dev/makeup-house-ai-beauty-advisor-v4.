import test from 'node:test';
import assert from 'node:assert/strict';
import {assessIndividualSuitability} from '../src/individual-suitability.mjs';
const p={id:'a',ingredients_json:'["Glycerin","Niacinamide"]'};
test('reported sensitivity exact match is flagged',()=>{const r=assessIndividualSuitability([p],{reported_sensitivities:' niacinamide، fragrance',skin_type:'dry'});assert.equal(r.products[0].status,'reported_sensitivity_match');assert.deepEqual(r.products[0].matchedIngredients,['niacinamide']);assert.ok(r.knownProfileFields.includes('skin_type'));});
test('no match does not establish suitability',()=>{assert.equal(assessIndividualSuitability([p],null).products[0].status,'individual_suitability_unestablished');});
test('missing ingredient data remains unknown',()=>{assert.equal(assessIndividualSuitability([{id:'b'}],{}).products[0].status,'ingredient_data_missing');});
