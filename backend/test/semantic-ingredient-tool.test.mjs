import test from 'node:test';
import assert from 'node:assert/strict';
import {executeSemanticTool} from '../src/semantic-tools.mjs';
const call=(name,query)=>({function:{name,arguments:JSON.stringify({query})}});
test('ingredient tool returns reviewed source and normalized INCI lookup',async()=>{
 const db={prepare(sql){assert.match(sql,/review_status='verified'/);return {bind(name){assert.equal(name,'niacinamide');return {async first(){return {id:'i1',inci_name:'Niacinamide',source_url:'https://example.org/review',facts_json:'{"role":"conditioning"}'};}};}};}};
 const result=await executeSemanticTool(db,call('lookup_verified_ingredient','Niacinamide'));
 assert.equal(result.records[0].id,'i1');
 assert.equal(result.records[0].source,'https://example.org/review');
});
test('unknown tool and contact-bearing input are rejected before database access',async()=>{
 await assert.rejects(executeSemanticTool(null,call('delete_customer','test')),/Unknown tool/);
 await assert.rejects(executeSemanticTool(null,call('lookup_verified_ingredient','777123456')),/Invalid query/);
});
