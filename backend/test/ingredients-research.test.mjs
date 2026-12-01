import test from 'node:test';
import assert from 'node:assert/strict';
import {lookupIngredient,handleIngredientResearch} from '../src/ingredients-research.mjs';
test('identity lookup uses fixed host and does not assert efficacy',async()=>{
 const rows=await lookupIngredient('salicylic acid',async(url,opts)=>{
 assert.equal(new URL(url).hostname,'pubchem.ncbi.nlm.nih.gov');assert.equal(opts.redirect,'error');
 return Response.json({PropertyTable:{Properties:[{CID:338,MolecularFormula:'C7H6O3'}]}});
 });
 assert.equal(rows[0].scope,'chemical_identity_only');assert.equal(rows[0].reviewStatus,'unreviewed');
});
test('unknown compound returns empty results',async()=>assert.deepEqual(await lookupIngredient('unknown',async()=>new Response(null,{status:404})),[]));
test('disabled research does not call upstream',async()=>{const u=new URL('https://test/v1/research/ingredients?q=water');assert.equal((await handleIngredientResearch(new Request(u),{}, {role:'manager'},u)).status,503);});
