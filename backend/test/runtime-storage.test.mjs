import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
const request=()=>new Request('https://example.test/v1/runtime/storage',{headers:{Authorization:'Bearer '+'a'.repeat(64)}});
function env(role='manager',fail=false){
 return {DB:{prepare(sql){return {bind(){return this},async first(){return sql.startsWith('SELECT staff.id')?{id:'s',role}:{ok:1}}}}},IMAGES:{async head(){if(fail)throw Error('unavailable');return null}}};
}
test('manager storage probe checks both bindings',async()=>{const res=await worker.fetch(request(),env());assert.equal(res.status,200);assert.deepEqual(await res.json(),{database:true,images:true});});
test('storage probe reports R2 failure',async()=>{const res=await worker.fetch(request(),env('manager',true));assert.equal(res.status,503);assert.deepEqual(await res.json(),{database:true,images:false});});
test('employee cannot probe storage',async()=>{assert.equal((await worker.fetch(request(),env('employee'))).status,403);});
test('anonymous cannot probe storage',async()=>{assert.equal((await worker.fetch(new Request('https://example.test/v1/runtime/storage'),env())).status,401);});

test('storage details diagnose missing Preview binding without leaking secrets or permitting employees',async()=>{const url='https://example.test/v1/runtime/storage-details',headers={Authorization:'Bearer '+'a'.repeat(64)};const response=await worker.fetch(new Request(url,{headers}),env());assert.equal(response.status,200);const body=await response.json();assert.equal(body.imageBindingPresent,true);assert.equal(body.imageBindingMethods.head,true);assert.equal(body.buildInspection.status,'NOT_RUN');assert.equal((await worker.fetch(new Request(url,{headers}),env('employee'))).status,403);const missing=env();delete missing.IMAGES;assert.equal((await (await worker.fetch(new Request(url,{headers}),missing)).json()).imageBindingPresent,false);});
