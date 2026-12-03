import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgentLoop} from '../src/agent-loop.mjs';
const call={id:'call1',type:'function',function:{name:'search_verified_products',arguments:JSON.stringify({query:'CeraVe'})}};
const env={OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'synthetic',DB:{prepare(){return {bind(){return {async all(){return {results:[{id:'p1',name:'CeraVe'}]}}}}}}}};
const request={instructions:'Synthetic test',input:'Find CeraVe',maxOutputTokens:128};
function transport(bodies){
 return async (_,options)=>{
 bodies.push(JSON.parse(options.body));
 return new Response(JSON.stringify({usage:{cost:0.00001},choices:[bodies.length===1?{finish_reason:'tool_calls',message:{tool_calls:[call]}}:{finish_reason:'stop',message:{content:'Verified candidate'}}]}));
 };
}
test('agent executes search and sends tool results to second model call',async()=>{
 const bodies=[];
 const result=await runAgentLoop(env,request,{authorize:async()=>true,capMicro:100,fetcher:transport(bodies)});
 assert.equal(result.actualMicro,20);
 assert.equal(bodies.length,2);
 assert.equal(bodies[1].tool_choice,'none');
 assert.equal(bodies[1].tools[0].function.name,'search_verified_products');
 assert.equal(bodies[1].messages.at(-1).tool_call_id,'call1');
 assert.equal(JSON.parse(bodies[1].messages.at(-1).content).candidates[0].id,'p1');
 assert.equal(result.text,'Verified candidate');
});
test('revocation prevents second cloud call',async()=>{
 const bodies=[];let count=0;
 await assert.rejects(runAgentLoop(env,request,{authorize:async()=>++count===1,capMicro:100,fetcher:transport(bodies)}),/authorization denied/);
 assert.equal(bodies.length,1);
});

test('insufficient remaining reserve prevents second call',async()=>{const bodies=[];await assert.rejects(runAgentLoop(env,request,{authorize:async()=>true,capMicro:15,perCallReserveMicro:10,fetcher:transport(bodies)}),/Insufficient remaining/);assert.equal(bodies.length,1);});

test('model cannot initiate a third call',async()=>{let calls=0;const fetcher=async()=>{calls++;return new Response(JSON.stringify({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[call]}}]}));};await assert.rejects(runAgentLoop(env,request,{authorize:async()=>true,capMicro:100,fetcher}),/Incomplete router response/);assert.equal(calls,2);});

test('adaptive loop uses three stages only when needed',async()=>{const bodies=[];const fetcher=async(_,o)=>{bodies.push(JSON.parse(o.body));const n=bodies.length;return new Response(JSON.stringify({usage:{cost:0.00001},choices:[n<3?{finish_reason:'tool_calls',message:{tool_calls:[{...call,id:'call'+n,function:{...call.function,arguments:JSON.stringify({query:n===1?'CeraVe':'Eucerin'})}}]}}:{finish_reason:'stop',message:{content:'Done'}}]}));};const result=await runAgentLoop(env,request,{authorize:async()=>true,capMicro:100,maxCalls:3,perCallReserveMicro:30,fetcher});assert.equal(result.actualMicro,30);assert.deepEqual(bodies.map(x=>x.tool_choice),['auto','auto','none']);assert.equal(bodies[2].messages.length,6);});
test('simple answer stops after one call even with larger stage allowance',async()=>{let calls=0;const fetcher=async()=>{calls++;return new Response(JSON.stringify({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:'Done'}}]}));};await runAgentLoop(env,request,{authorize:async()=>true,capMicro:100,maxCalls:4,fetcher});assert.equal(calls,1);});

test('a completed model stage cannot dispatch tools if no final request can be reserved',async()=>{
 let reads=0,providerCalls=0;
 const scoped={...env,DB:{prepare(...args){reads++;return env.DB.prepare(...args);}}};
 await assert.rejects(runAgentLoop(scoped,request,{
  authorize:async()=>true,capMicro:15,perCallReserveMicro:10,fetcher:async(...args)=>{
   providerCalls++;
   return transport([])(...args);
  }
 }),/Insufficient remaining/);
 assert.equal(providerCalls,1);
 assert.equal(reads,0);
});

test('a bounded multistage transcript retains call pairing and reaches final synthesis',async()=>{
 const scoped={...env,DB:{prepare(){return {bind(){return {all:async()=>({results:[{id:'public-product',name:'مكوّن تجريبي '.repeat(235)}]})};}};}}};
 const requestAr={...request,input:'ذلحين أشتي أراجع أسماء الخيارات. لا، قصدي المقارنة بين الأسماء قبل اختيار أي منتج.'};
 const bodies=[];
 const output=await runAgentLoop(scoped,requestAr,{authorize:async()=>true,capMicro:100,maxCalls:3,perCallReserveMicro:30,fetcher:async(_,options)=>{
  const body=JSON.parse(options.body);bodies.push(body);
  const stage=bodies.length;
  if(stage<3){
   const calls=['ألف','باء'].map((word,i)=>({id:'round-'+stage+'-'+i,type:'function',function:{
    name:'search_verified_products',arguments:JSON.stringify({query:(stage===1?'مرطب ':'منظف ')+word})
   }}));
   return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:calls}}]});
  }
  const messages=body.messages.slice(2);
  assert.ok(JSON.stringify(messages).length<=12000);
  const assistantIds=messages.flatMap(m=>m.tool_calls?.map(c=>c.id)??[]);
  const results=messages.filter(m=>m.role==='tool');
  assert.deepEqual(results.map(m=>m.tool_call_id),assistantIds);
  const parsed=results.map(m=>JSON.parse(m.content));
  assert.ok(parsed.some(value=>value.status==='omitted_context_limit'));
  assert.ok(parsed.some(value=>value.candidates?.[0]?.id==='public-product'));
  assert.ok(parsed.filter(value=>value.status==='omitted_context_limit').every(value=>!Object.hasOwn(value,'candidates')));
  assert.equal(body.tool_choice,'none');
  return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:'نحتاج اختيار المنتج أولًا'}}]});
 }});
 assert.equal(bodies.length,3);
 assert.equal(output.actualMicro,30);
});
