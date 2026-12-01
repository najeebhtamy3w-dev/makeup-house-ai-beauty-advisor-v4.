import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAnalysisGenerate} from '../src/analysis-generate.mjs';
const u=new URL('https://test/v1/products/p1/analysis/generate'),staff={id:'m1',role:'manager'};
function env(existing,evidence=true){
 const prepare=sql=>({bind:()=>({first:async()=>sql.includes('FROM products')?{id:'p1',revision:1}:existing,all:async()=>({results:evidence?[{id:'e1',source_url:'https://example.org',claim:'label',evidence_type:'label'}]:[]})})});
 return {DB:{prepare}};
}
const run=(e,s=staff)=>handleAnalysisGenerate(new Request(u,{method:'POST'}),e,s,u,()=>{throw Error('Unexpected upstream call')});
test('employee denied',async()=>assert.equal((await run({}, {role:'employee'})).status,403));
test('existing analysis reused without AI credentials',async()=>{const r=await run(env({review_status:'verified'}));assert.equal((await r.json()).cached,true);});
test('missing evidence blocks generation',async()=>assert.equal((await run(env(null,false))).status,409));
test('disabled AI blocks generation',async()=>assert.equal((await run(env(null))).status,503));
