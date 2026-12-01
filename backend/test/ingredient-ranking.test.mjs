import test from 'node:test';
import assert from 'node:assert/strict';
import {rankIngredientContext} from '../src/ingredient-ranking.mjs';
test('semantic ranking preserves exact identities and compatibility',async()=>{
 const db={prepare:()=>({bind:()=>({first:async()=>null,run:async()=>({})})})};
 const a={id:'a',name:'Glycerin',source:'https://example.org/a',facts:{}},b={id:'b',name:'Niacinamide',source:'https://example.org/b',facts:{}};
 const context={records:[a,b],compatibility:{status:'precautions_found'},coverage:'verified_exact_names_only'};
 const result=await rankIngredientContext(db,'ترطيب',context,{model:'m',embed:async texts=>({model:'m',vectors:texts.map(t=>t.includes('Glycerin')?[0,1]:[1,0])})});
 assert.deepEqual(result.records,[b,a]);assert.equal(result.compatibility,context.compatibility);assert.equal(result.coverage,context.coverage);
});
test('empty ingredient context avoids provider calls',async()=>{const c={records:[]};assert.equal(await rankIngredientContext(null,'x',c,{embed:()=>assert.fail()}),c);});
