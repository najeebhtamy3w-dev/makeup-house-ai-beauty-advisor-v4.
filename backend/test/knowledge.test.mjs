import test from 'node:test';
import assert from 'node:assert/strict';
import {retrieveEvidence} from '../src/knowledge.mjs';
test('no products requires no database access',async()=>assert.deepEqual(await retrieveEvidence(null,[]),[]));
test('evidence query limits to verified current revision and filters unsafe links',async()=>{
 let query,args;
 const db={prepare(sql){query=sql;return {bind(...a){args=a;return {all:async()=>({results:[{id:'e1',source_url:'https://example.org/source',claim:'label statement',evidence_type:'label'},{id:'e2',source_url:'javascript:alert(1)',claim:'bad'},{id:'e3',source_url:'https://user:pass@example.org',claim:'bad'}]})}}}}};
 const result=await retrieveEvidence(db,[{id:'p1',revision:3}]);
 assert.match(query,/review_status='verified'/);assert.deepEqual(args,['p1',3]);assert.equal(result.length,1);assert.equal(result[0].revision,3);assert.equal(result[0].id,'e1');
});

test('retrieval excludes malformed and oversized claims without truncating evidence',async()=>{const base={source_url:'https://example.org/source',evidence_type:'label'};const rows=[{...base,id:'a',claim:'valid'},{...base,id:'b',claim:'x'.repeat(501)},{...base,id:'c',claim:null},{...base,id:'d',claim:' '},{...base,id:'a',claim:'duplicate'}];const db={prepare(){return {bind(){return {all:async()=>({results:rows})}}}}};const result=await retrieveEvidence(db,[{id:'p1',revision:1}]);assert.deepEqual(result.map(x=>[x.id,x.claim]),[['a','valid']]);});
