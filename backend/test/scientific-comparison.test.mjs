import test from 'node:test';
import assert from 'node:assert/strict';
import {compareScientificProducts} from '../src/product-comparison.mjs';
const db={prepare:()=>({bind:()=>({all:async()=>({results:[]})})})};
const a={id:'a',name:'A',revision:1,ingredients_json:'["Glycerin","Niacinamide"]'},b={id:'b',name:'B',revision:1,ingredients_json:'["glycerin","Panthenol"]'};
test('scientific comparison identifies recorded overlap without efficacy inference',async()=>{const r=await compareScientificProducts(db,[a,b],['a','b']);assert.deepEqual(r.commonRecordedIngredients,['glycerin']);assert.deepEqual(r.products[0].uniqueRecordedIngredients,['niacinamide']);assert.equal(r.efficacyStatus,'no_comparative_conclusion');assert.equal(r.suitabilityStatus,'requires_individual_context_and_review');});
test('missing ingredient list does not imply absence',async()=>{const r=await compareScientificProducts(db,[a,{...b,ingredients_json:null}],['a','b']);assert.equal(r.products[1].ingredientListStatus,'unknown');assert.deepEqual(r.products[0].uniqueRecordedIngredients,[]);});
test('unselected product rejected before evidence lookup',async()=>{await assert.rejects(()=>compareScientificProducts(null,[a],['a','b']),/not selected/);});
