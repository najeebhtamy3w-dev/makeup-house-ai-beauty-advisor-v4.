import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverGeneralKnowledge} from '../src/general-knowledge.mjs';
test('general discovery queries verified facts only and preserves background scope',async()=>{
 const db={prepare(sql){assert.match(sql,/review_status='verified'/);return {bind(...args){assert.ok(args.includes('%glycerin%'));return {all:async()=>({results:[{id:'1',inci_name:'Glycerin',source_url:'https://example.org',facts_json:'{"role":"humectant"}'},{id:'2',inci_name:'bad',source_url:'http://example.org',facts_json:'{}'}]})}}}}};
 const r=await discoverGeneralKnowledge(db,'glycerin');assert.equal(r.length,1);assert.equal(r[0].scope,'ingredient_background_only');assert.equal(r[0].name,'Glycerin');
});
test('empty query does not access database',async()=>assert.deepEqual(await discoverGeneralKnowledge(null,'?'),[]));
