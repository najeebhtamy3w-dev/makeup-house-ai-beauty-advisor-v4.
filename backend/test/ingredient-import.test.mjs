import test from 'node:test';
import assert from 'node:assert/strict';
import {handleIngredientImport} from '../src/ingredient-import.mjs';
const url=new URL('https://example.org/v1/research/ingredients/import?name=Glycerol&cid=753');
const req=()=>new Request(url,{method:'POST'});
test('employee cannot import',async()=>assert.equal((await handleIngredientImport(req(),{}, {role:'employee'},url)).status,403));
test('disabled research does not fetch',async()=>assert.equal((await handleIngredientImport(req(),{}, {role:'manager'},url,()=>{throw Error('unexpected');})).status,503));
test('candidate mismatch does not persist',async()=>assert.equal((await handleIngredientImport(req(),{RESEARCH_ENABLED:'true'}, {role:'manager'},url,async()=>new Response(JSON.stringify({PropertyTable:{Properties:[{CID:123}]}})))).status,404));
test('selected candidate saved as draft identity only',async()=>{let sql,args;const env={RESEARCH_ENABLED:'true',DB:{prepare(s){sql=s;return {bind(...a){args=a;return {run:async()=>({meta:{changes:1}})}}}}}};const response=await handleIngredientImport(req(),env,{role:'manager'},url,async()=>new Response(JSON.stringify({PropertyTable:{Properties:[{CID:753,MolecularFormula:'C3H8O3'}]}})));assert.equal(response.status,201);assert.equal((await response.json()).status,'draft');assert.match(sql,/INSERT INTO ingredient_knowledge/);assert.equal(JSON.parse(args[4]).scope,'chemical_identity_only');});
