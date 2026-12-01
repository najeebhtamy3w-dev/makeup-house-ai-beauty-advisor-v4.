import test from 'node:test';
import assert from 'node:assert/strict';
import {assessIndividualSuitability,enforceIndividualSuitability} from '../src/individual-suitability.mjs';
const generated={kind:'advice',answer:'Use product A every day',claims:[{productId:'a',text:'Use A'}],limitations:[]};
test('blocks unsafe prose and claims regardless of model compliance',()=>{const scope=assessIndividualSuitability([{id:'a',ingredients_json:'["Niacinamide"]'}],{reported_sensitivities:'niacinamide'});const result=enforceIndividualSuitability(generated,scope);assert.equal(result.kind,'clarification');assert.deepEqual(result.claims,[]);assert.ok(!result.answer.includes(generated.answer));});
test('no reported match preserves existing scientific review',()=>{assert.equal(enforceIndividualSuitability(generated,assessIndividualSuitability([],null)),generated);});
test('mixed selection blocks indirect recommendations too',()=>{const scope=assessIndividualSuitability([{id:'a',ingredients_json:'["Glycerin"]'},{id:'b',ingredients_json:'["Fragrance"]'}],{reported_sensitivities:'fragrance'});assert.equal(enforceIndividualSuitability(generated,scope).kind,'clarification');});
