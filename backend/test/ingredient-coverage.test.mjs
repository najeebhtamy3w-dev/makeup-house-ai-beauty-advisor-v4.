import test from 'node:test';
import assert from 'node:assert/strict';
import {ingredientContext} from '../src/ingredient-context.mjs';
test('partial ingredient knowledge is visible',async()=>{
 const db={prepare(){return {bind(name){return {first:async()=>name==='glycerin'?{id:'a',inci_name:'Glycerin',source_url:'https://example.org/a',facts_json:'{}'}:null}}}}};
 const result=await ingredientContext(db,[{ingredients_json:'["Glycerin","Unknown","glycerin"]'},{ingredients_json:'null'}]);
 assert.deepEqual(result.coverageDetails,{requested:2,matched:1,incompleteLists:1,lookupLimit:50});
 assert.equal(result.compatibility.status,'insufficient_identity');
});
test('empty products require no database access',async()=>{
 const result=await ingredientContext(null,[]);
 assert.equal(result.coverageDetails.requested,0);
 assert.equal(result.coverageDetails.matched,0);
});
