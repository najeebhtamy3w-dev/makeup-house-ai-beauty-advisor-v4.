import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';

const actor={id:'m',role:'manager'};
const search={id:'search-local',type:'function',function:{name:'search_verified_products',arguments:'{"query":"مرطب"}'}};
const stage=(micro=17)=>Response.json({usage:{cost:micro/1e6},choices:[{finish_reason:'tool_calls',message:{tool_calls:[search]}}]});
function fixture(){
 const {sqlite,DB}=sqliteFixture();
 sqlite.exec("INSERT INTO staff VALUES('m','manager',1);INSERT INTO products(id,name,review_status) VALUES('p','مرطب','verified');");
 sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
 const env={DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_AGENT_TOOLS_ENABLED:'true',AI_REQUEST_RESERVE_MICRO:'1000'};
 const request=(send,extra={})=>handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question:'لا، قصدي أشتي أراجع المرطب بس'})}),{...env,...extra},actor,send);
 const totals=()=>({...sqlite.prepare('SELECT spent,reserved FROM ai_budget').get(),requests:sqlite.prepare('SELECT status,actual_micro FROM ai_requests ORDER BY rowid').all().map(r=>({...r})),messages:sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get().n});
 return {sqlite,DB,env,request,totals};
}
test('known first stage and billed incomplete final stage both settle; no replacement answer',async()=>{
 const f=fixture();try{
  let paid=0;
  const r=await f.request(async()=>++paid===1?stage():Response.json({usage:{cost:0.000003},choices:[{finish_reason:'length',message:{content:'جواب ناقص'}}]}));
  assert.equal(r.status,503);assert.equal(paid,2);assert.equal((await r.json()).answer,undefined);
  assert.deepEqual(f.totals(),{spent:20,reserved:0,requests:[{status:'settled',actual_micro:20}],messages:0});
 }finally{f.sqlite.close();}
});
test('external tool failure before a final model request settles only already-known usage',async()=>{
 const f=fixture();try{
  let gpt=0;
  const r=await f.request(async url=>{
   if(url.startsWith('https://www.ebi.ac.uk/'))throw new Error('source interrupted');
   gpt++;return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[{...search,function:{name:'search_scientific_literature',arguments:'{"query":"skin barrier"}'}}]}}]});
  },{RESEARCH_ENABLED:'true'});
  assert.equal(r.status,503);assert.equal(gpt,1);
  assert.deepEqual(f.totals(),{spent:10,reserved:0,requests:[{status:'settled',actual_micro:10}],messages:0});
 }finally{f.sqlite.close();}
});
test('an interrupted dispatched model call retains the uncertain reservation',async()=>{
 const f=fixture();try{
  let calls=0;assert.equal((await f.request(async()=>{if(++calls===1)return stage();throw new Error('network lost');})).status,503);
  assert.deepEqual(f.totals(),{spent:0,reserved:1000,requests:[{status:'uncertain',actual_micro:null}],messages:0});
 }finally{f.sqlite.close();}
});
test('concurrent failed outputs settle independently and keep a lost settlement acknowledgement idempotent',async()=>{
 const f=fixture();try{
  let lost=false;
  const wrapped={...f.DB,prepare(sql){const stmt=f.DB.prepare(sql);return {...stmt,bind(...args){return {...stmt.bind(...args),settlement:sql.includes('spent=spent+')};}};},batch:async stmts=>{
   const results=await f.DB.batch(stmts);
   if(!lost&&stmts.some(s=>s.settlement)){lost=true;throw new Error('lost acknowledgement after commit');}
   return results;
  }};
  // Interleave two requests between their initial dispatches. The local
  // wrapper serializes transactions like D1, not the two HTTP requests.
  let transaction=Promise.resolve();
  const serial={...wrapped,batch(statements){
   const next=transaction.then(()=>wrapped.batch(statements));
   transaction=next.catch(()=>{});
   return next;
  }};
  const completion=()=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:'ليس JSON'}}]});
  const results=await Promise.all([f.request(completion,{DB:serial}),f.request(completion,{DB:serial})]);
  assert.deepEqual(results.map(r=>r.status),[502,502]);assert.equal(lost,true);
  assert.deepEqual(f.totals(),{spent:20,reserved:0,requests:[{status:'settled',actual_micro:10},{status:'settled',actual_micro:10}],messages:0});
 }finally{f.sqlite.close();}
});

test('billed embedding with invalid vector contract settles without calling chat',async()=>{
 const f=fixture();try{
  f.sqlite.exec("INSERT INTO consultations(id,staff_id,product_ids_json) VALUES('synthetic','m','[]')");
  const row=f.sqlite.prepare("INSERT INTO messages(id,consultation_id,role,body) VALUES(?,'synthetic','user',?)");
  for(let i=0;i<14;i++)row.run('fixture-'+i,'مراجعة المرطب '+i);
  const req=new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({consultationId:'synthetic',question:'أشتي أراجع المرطب'})});
  const urls=[];
  const r=await handleAdvisor(req,{...f.env,AI_CONVERSATION_RECALL_ENABLED:'true',AI_EMBEDDINGS_ENABLED:'true',
   AI_EMBEDDING_RESERVE_MICRO:'500',OPENROUTER_EMBEDDING_MODEL:'fixture-embed'},actor,async url=>{
   urls.push(url);return Response.json({model:'different-model',data:[],usage:{cost:0.000011}});
  });
  assert.equal(r.status,503);
  assert.deepEqual(urls,['https://openrouter.ai/api/v1/embeddings']);
  assert.deepEqual(f.totals(),{spent:11,reserved:0,requests:[{status:'settled',actual_micro:11}],messages:14});
 }finally{f.sqlite.close();}
});

test('a reported charge larger than the full request reservation is not silently booked',async()=>{
 const f=fixture();try{
  const r=await f.request(async()=>stage(3000));
  assert.equal(r.status,503);
  assert.deepEqual(f.totals(),{spent:0,reserved:1000,requests:[{status:'uncertain',actual_micro:null}],messages:0});
 }finally{f.sqlite.close();}
});

test('runtime advisor settles an undispatched paid request and never posts when pricing exceeds the reservation',async t=>{
 const f=fixture();
 try{
  const model='openai/fixture';
  const upstream=t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(options.method!=='GET')return Response.json({usage:{cost:0},choices:[{finish_reason:'stop',message:{content:'{}'}}]});
   if(url.endsWith('/key'))return Response.json({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true,workspace_id:'test-workspace'}});
   if(url.includes('/byok?'))return Response.json({data:[],total_count:0});
   return Response.json({data:{id:model,architecture:{output_modalities:['text']},endpoints:[{
    model_id:model,context_length:8192,max_prompt_tokens:8192,max_completion_tokens:2048,tag:'openai',
    supported_parameters:['max_tokens','tools'],pricing:{prompt:'0.000001',completion:'0.000001',request:'0',image:'0'}
   }]}});
  });
  const result=await f.request(undefined,{OPENROUTER_MODEL:model});
  assert.deepEqual(upstream.mock.calls.map(call=>call.arguments[1].method),['GET','GET','GET']);
  assert.equal(result.status,409);
  assert.deepEqual(f.totals(),{spent:0,reserved:0,requests:[{status:'settled',actual_micro:0}],messages:0});
 }finally{f.sqlite.close();}
});
