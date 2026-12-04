import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import {disabledTestPlugins,sha256,testWindowRecord as record} from '../src/provider-test-window.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';

const origin='https://preview.example',model='openai/gpt-4.1-mini',key='synthetic-key',staff={id:'synthetic-manager',role:'manager'};
const question='اختبار اصطناعي: استخدم أداة lookup_verified_ingredient للبحث عن niacinamide، ثم أخبرني باختصار بما وجدته وحدود الدليل، دون اختلاق.';
const args='{"query":"niacinamide"}',wireCall={id:'call-fixture',type:'function',function:{name:'lookup_verified_ingredient',arguments:args}};
const answer='هذه معلومات عامة عن المكوّن، وليست حكمًا على منتج بعينه.';

async function fixture(t,{call=wireCall,dbFailure=false}={}){
 const {sqlite,DB}=sqliteFixture();
 t.after(()=>sqlite.close());
 sqlite.prepare('INSERT INTO staff VALUES(?,?,1)').run(staff.id,staff.role);
 sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,1000000)').run(new Date().toISOString().slice(0,7));
 sqlite.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES('fixture-ing','Niacinamide','niacinamide','https://example.org/fixture','{}','verified')").run();
 const now=Date.now(),hash=await sha256(question);
 const before=structuredClone(record);
 t.after(()=>{for(const k of Object.keys(record))delete record[k];Object.assign(record,before);});
 Object.assign(record,{authority:'OWNER_V2.3',enabled:true,id:'offline-fixture',observedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+300000).toISOString(),origin,model,staffId:staff.id,workspaceId:'fixture',keyHash:await sha256(key),plugins:disabledTestPlugins.map(p=>({...p,preventOverrides:false})),questionHashes:[hash],smokeQuestionHash:hash,syntheticProductIds:[],syntheticCustomerIds:[]});
 const env={AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:key,OPENROUTER_MODEL:model,AI_REQUEST_RESERVE_MICRO:'900000',AI_AGENT_TOOLS_ENABLED:'true',AI_TEST_WINDOW_ID:record.id,AI_RUNTIME_ORIGIN:origin,DB:dbFailure?{...DB,prepare(sql){if(sql.includes('FROM ingredient_knowledge WHERE normalized_name'))throw Error('D1_ERROR: synthetic detail');return DB.prepare(sql);}}:DB};
 const bodies=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  // No fallback to network; exactly the known metadata and generation URLs.
  assert.equal(new URL(url).origin,'https://openrouter.ai');
  const path=new URL(url).pathname;
  if(path==='/api/v1/key'&&o.method==='GET')return Response.json({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true,workspace_id:'fixture'}});
  if(path==='/api/v1/byok'&&o.method==='GET')return Response.json({data:[],total_count:0});
  if(path===`/api/v1/models/${model}/endpoints`&&o.method==='GET')return Response.json({data:{id:model,architecture:{output_modalities:['text']},endpoints:[{model_id:model,context_length:10000,max_prompt_tokens:null,max_completion_tokens:2048,tag:'openai',supported_parameters:['tools','max_tokens'],pricing:{prompt:'0.0000004',completion:'0.0000016'}}]}});
  assert.equal(path,'/api/v1/chat/completions');assert.equal(o.method,'POST');
  const body=JSON.parse(o.body);bodies.push(body);
  assert.deepEqual(body.plugins,disabledTestPlugins);
  assert.equal(body.provider.allow_fallbacks,false);
  assert.equal(body.model,model);
  if(bodies.length===1){assert.equal(body.tool_choice,'auto');return Response.json({id:'gen-first',model,usage:{cost:0.0002379},choices:[{finish_reason:'tool_calls',message:{tool_calls:[call]}}]});}
  assert.equal(bodies.length,2);
  assert.equal(body.tool_choice,'none');
  assert.deepEqual(body.messages.at(-2),{role:'assistant',content:null,tool_calls:[wireCall]});
  const data=body.messages.at(-1);
  assert.equal(data.role,'tool');assert.equal(data.tool_call_id,wireCall.id);
  assert.equal(JSON.parse(data.content).records[0].id,'fixture-ing');
  assert.match(JSON.parse(data.content).limitation,/not evidence for a specific product/);
  return Response.json({id:'gen-final',model,usage:{cost:0.0000999},choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'advice',answer,claims:[],limitations:[]})}}]});
 });
 const response=await handleAdvisor(new Request(origin+'/v1/advisor',{method:'POST',body:JSON.stringify({question})}),env,staff);
 return {response,data:await response.json(),bodies,sqlite};
}

for(const variant of [false,true])test(variant?'scoped advisor completes both rounds when provider tool call carries response-only metadata':'scoped advisor completes both rounds with canonical provider tool call',async t=>{
 const call=variant?{...wireCall,index:0,provider_metadata:{marker:'fixture'},function:{...wireCall.function,provider_extra:'fixture'}}:wireCall;
 const {response,data,bodies,sqlite}=await fixture(t,{call});
 assert.equal(response.status,200,JSON.stringify(data));
 assert.equal(bodies.length,2);
 assert.equal(data.answer,answer);
 assert.ok(data.consultationId);
 assert.equal(data.testEvidence.actualMicro,338);
 assert.equal(data.testEvidence.scientificReviewApplied,true);
 assert.deepEqual(data.testEvidence.receipts.map(({finishReason})=>finishReason),['tool_calls','stop']);
 assert.deepEqual(data.testEvidence.receipts[0].toolCallMetadata,{hasIndex:variant,hasExtraFields:variant});
 assert.equal(sqlite.prepare('SELECT count(*) n FROM messages').get().n,2);
 assert.deepEqual({...sqlite.prepare('SELECT spent,reserved FROM ai_budget').get()},{spent:338,reserved:0});
});

for(const mode of ['unapproved_tool','db_failure'])test('scoped advisor fails closed and settles known first-round charge: '+mode,async t=>{
 const dbFailure=mode==='db_failure',call=dbFailure?wireCall:{...wireCall,index:0,function:{...wireCall.function,name:'unapproved_tool'}};
 const {response,data,bodies,sqlite}=await fixture(t,{call,dbFailure});
 assert.equal(response.status,503);
 assert.equal(data.testEvidence.failureCode,dbFailure?'DATABASE_OPERATION_FAILED':'TOOL_NOT_AUTHORIZED');
 assert.equal(bodies.length,1);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM messages').get().n,0);
 assert.deepEqual({...sqlite.prepare('SELECT spent,reserved FROM ai_budget').get()},{spent:238,reserved:0});
 assert.ok(!JSON.stringify(data).includes('synthetic detail'));
});
