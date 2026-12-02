import test from 'node:test';
import assert from 'node:assert/strict';
import {handleBudgetStatus} from '../src/budget-status.mjs';
const url=new URL('https://test/v1/runtime/ai-budget');
function env(row={limit_micro:1000000,spent:10000,reserved:20000}){return {OPENROUTER_API_KEY:'never-output-this',DB:{prepare(){return {bind(){return {first:async()=>row}}}}}};}
const call=(e=env(),data={limit:1,limit_remaining:0.9,usage:0.1,limit_reset:null,include_byok_in_limit:true},role='manager')=>handleBudgetStatus(new Request(url),e,{role},url,async(u,options)=>{assert.equal(u,'https://openrouter.ai/api/v1/key');assert.equal(options.headers.Authorization,'Bearer never-output-this');return Response.json({data:{...data,label:'private-label'}});});
test('budget metadata is manager only',async()=>assert.equal((await call({},null,'employee')).status,403));
test('reports local reservations and bounded provider cap without secrets',async()=>{const r=await call();assert.equal(r.status,200);const body=await r.json();assert.equal(body.local.remainingMicro,970000);assert.equal(body.provider.remainingMicro,900000);assert.equal(body.testBudgetEligible,true);assert.ok(!JSON.stringify(body).includes('never-output-this'));assert.ok(!JSON.stringify(body).includes('private-label'));});
test('unlimited or missing provider limit fails closed',async()=>{for(const limit of [undefined,null,'1',Infinity,-1]){const r=await call(env(),{limit,limit_remaining:1,usage:0});assert.equal(r.status,503);assert.equal((await r.json()).testBudgetEligible,false);}});
test('recurring or larger cap cannot authorize one dollar test allowance',async()=>{for(const data of [{limit:2,limit_remaining:1,usage:1},{limit:1,limit_remaining:1,usage:0,limit_reset:'monthly'}])assert.equal((await (await call(env(),data)).json()).testBudgetEligible,false);});
test('invalid local or absent provider budget blocks verification',async()=>{assert.equal((await call(env({limit_micro:1,spent:2,reserved:0}))).status,503);const e=env();delete e.OPENROUTER_API_KEY;assert.equal((await call(e)).status,503);});

test('missing reset and BYOK policy cannot authorize a live test',async()=>{for(const data of [{limit:1,limit_remaining:1,usage:0,include_byok_in_limit:true},{limit:1,limit_remaining:1,usage:0,limit_reset:null}])assert.equal((await (await call(env(),data)).json()).testBudgetEligible,false);});
