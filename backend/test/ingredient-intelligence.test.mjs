import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeIngredient,retrieveIngredientKnowledge} from '../src/ingredient-knowledge.mjs';
import {checkCompatibility} from '../src/ingredient-compatibility.mjs';
test('normalize identity without guessing synonyms',()=>assert.equal(normalizeIngredient('  Salicylic   Acid '),'salicylic acid'));
test('unverified or absent ingredient not invented',async()=>assert.deepEqual(await retrieveIngredientKnowledge({prepare(){return {bind(){return {first:async()=>null}}}}},['unknown']),[]));
test('missing identity fails conservatively',async()=>assert.equal((await checkCompatibility(null,[])).status,'insufficient_identity'));
test('no interaction rule does not imply safe',async()=>{const r=await checkCompatibility({prepare(){return {bind(){return {all:async()=>({results:[]})}}}}},[{id:'a'},{id:'b'}]);assert.equal(r.status,'no_verified_rule_found');assert.match(r.limitation,/does not establish safety/);});
