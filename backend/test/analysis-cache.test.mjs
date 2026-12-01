import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceFingerprint,retrieveAnalyses} from '../src/analysis-cache.mjs';
const p={id:'p1',revision:1,ingredients_json:'["water"]'};
const e={id:'e1',productId:'p1',revision:1,source:'https://example.org',claim:'label',type:'label'};
test('retracted evidence changes cache fingerprint',async()=>assert.notEqual(await evidenceFingerprint(p,[e]),await evidenceFingerprint(p,[])));
test('revision changes cache fingerprint',async()=>assert.notEqual(await evidenceFingerprint(p,[]),await evidenceFingerprint({...p,revision:2},[])));
test('only reviewed current analysis retrieved',async()=>{
 let sql,args;const db={prepare(s){sql=s;return {bind(...a){args=a;return {first:async()=>({analysis_json:'{"summary":"test"}'})}}}}};
 const result=await retrieveAnalyses(db,[p],[e]);assert.match(sql,/review_status='verified'/);assert.equal(args[2],await evidenceFingerprint(p,[e]));assert.equal(result[0].analysis.summary,'test');
});
test('invalid cached JSON excluded',async()=>{
 const db={prepare(){return {bind(){return {first:async()=>({analysis_json:'bad'})}}}}};
 assert.deepEqual(await retrieveAnalyses(db,[p],[]),[]);
});
