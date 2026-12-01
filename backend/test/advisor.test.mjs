import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import worker from '../src/worker.mjs';
const staff={id:'s1',role:'employee'};
const env={AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'mock',OPENROUTER_MODEL:'mock',AI_REQUEST_RESERVE_MICRO:'1000'};
const req=(body)=>new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify(body)});
const noFetch=async()=>{throw Error('unexpected upstream')};
test('anonymous advisor denied',async()=>assert.equal((await worker.fetch(req({question:'skin'}),{})).status,401));
test('disabled advisor fails closed',async()=>assert.equal((await handleAdvisor(req({question:'skin'}),{},staff,noFetch)).status,503));
test('invalid budget config fails closed',async()=>assert.equal((await handleAdvisor(req({question:'skin'}),{...env,AI_REQUEST_RESERVE_MICRO:'0'},staff,noFetch)).status,503));
test('invalid question denied',async()=>assert.equal((await handleAdvisor(req({question:''}),env,staff,noFetch)).status,400));
test('unverified product denied',async()=>assert.equal((await handleAdvisor(req({question:'skin',productIds:['p1']}),{...env,DB:{prepare(){return {bind(){return {first:async()=>null}}}}}},staff,noFetch)).status,400));
test('exhausted budget denies upstream',async()=>{
 let calls=0;
 const db={prepare(){return {bind(){return {}}}},batch:async()=>[{meta:{changes:0}},{meta:{changes:0}}]};
 assert.equal((await handleAdvisor(req({question:'skin'}),{...env,DB:db},staff,async()=>{calls++;})).status,429);
 assert.equal(calls,0);
});
test('mock successful request settles reported cost',async()=>{
 let batches=0;
 const db={prepare(sql){return {bind(...args){return {sql,args}}}},batch:async()=>{batches++;return [{meta:{changes:1}},{meta:{changes:1}}]}};
 const r=await handleAdvisor(req({question:'العناية بالبشرة'}),{...env,DB:db},staff,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:'نصيحة تجريبية'}}],usage:{cost:0.0001},model:'mock'}));
 assert.equal(r.status,200);assert.equal(batches,2);assert.equal((await r.json()).answer,'نصيحة تجريبية');
});
