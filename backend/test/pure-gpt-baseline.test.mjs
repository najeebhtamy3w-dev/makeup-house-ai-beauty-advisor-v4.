import test from 'node:test';import assert from 'node:assert/strict';
import {tokenHash} from '../src/sessions.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';import {handlePureBaseline,baselineMessages} from '../src/pure-gpt-baseline.mjs';import {testWindowRecord as record,sha256} from '../src/provider-test-window.mjs';
const base='https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev';
async function fixture(){
 const prior=structuredClone(record),now=Date.now(),staff={id:'dev33-baseline',role:'manager'};
 Object.assign(record,{enabled:true,observedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+3599000).toISOString(),generalStaffIds:[staff.id],workspaceId:'test-workspace',keyHash:await sha256('test-only-key')});
 const f=sqliteFixture();f.sqlite.prepare('INSERT INTO staff VALUES(?,?,1)').run(staff.id,'manager');await f.DB.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES(?,?,?)').bind(await tokenHash('s'.repeat(64)),staff.id,now+3600000).run();f.sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,1000000)').run(new Date().toISOString().slice(0,7));
 const queries=[],bodies=[],env={DB:{...f.DB,prepare(sql){queries.push(sql);assert.doesNotMatch(sql,/FROM (?:ingredient_knowledge|product_evidence|customer_memory|knowledge_epochs|products)\b/i);return f.DB.prepare(sql);}},PURE_GPT_BASELINE_ENABLED:'true',AI_ENABLED:'true',AI_REQUEST_RESERVE_MICRO:'900000',AI_TEST_WINDOW_ID:record.id,OPENROUTER_API_KEY:'test-only-key',OPENROUTER_MODEL:'openai/gpt-4.1-mini',AI_AGENT_TOOLS_ENABLED:'true',AI_CUSTOMER_MEMORY_ENABLED:'true',AI_GENERAL_KNOWLEDGE_ENABLED:'true'};
 let unknown=false,incomplete=false,rate=false;
 const fetcher=async(url,o)=>{
 if(url.endsWith('/key'))return Response.json({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true,workspace_id:'test-workspace'}});
 if(url.includes('/byok?'))return Response.json({data:[],total_count:0});
 if(url.endsWith('/endpoints'))return Response.json({data:{id:env.OPENROUTER_MODEL,architecture:{output_modalities:['text']},endpoints:[{model_id:env.OPENROUTER_MODEL,context_length:10000,max_prompt_tokens:null,max_completion_tokens:2048,tag:'openai',supported_parameters:['max_tokens'],pricing:{prompt:'0.0000004',completion:'0.0000016'}}]}});
 assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');const b=JSON.parse(o.body);bodies.push(b);assert.ok(b.messages.every(m=>['user','assistant'].includes(m.role)));assert.equal(b.tools,undefined);assert.equal(b.response_format,undefined);assert.equal(b.tool_choice,undefined);assert.ok(b.plugins.every(p=>p.enabled===false));
 if(rate)return new Response('private provider error body',{status:429});
 return Response.json({id:'gen-baseline-test',model:env.OPENROUTER_MODEL,usage:unknown?{}:{cost:0.0001,prompt_tokens:20,completion_tokens:10},choices:[{finish_reason:incomplete?'length':'stop',message:{content:'**نص GPT الأصلي**\nسطر آخر بلا قالب JSON.'}}]});
 };
 return {...f,staff,env,queries,bodies,unknown(){unknown=true;},incomplete(){incomplete=true;},rate(){rate=true;},call:(input,origin=base,s=staff)=>handlePureBaseline(new Request(origin+'/v1/advisor',{method:'POST',headers:{Authorization:'Bearer '+'s'.repeat(64)},body:JSON.stringify(input)}),env,s,fetcher),cleanup(){Object.keys(record).forEach(k=>delete record[k]);Object.assign(record,prior);}};
}
test('single turn sends only the current untouched question, raw text returns without science rewrite or knowledge access',async()=>{const f=await fixture();try{const control=await f.call({question:'/baseline single',productIds:[]});const {consultationId}=await control.json();assert.equal(f.bodies.length,0);for(const q of ['سؤال أول','سؤال ثان']){const r=await f.call({question:q,consultationId});assert.equal(r.status,200);const d=await r.json();assert.equal(d.answer,'**نص GPT الأصلي**\nسطر آخر بلا قالب JSON.');assert.equal(d.baseline.inputMessageCount,1);assert.deepEqual(f.bodies.at(-1).messages,[{role:'user',content:q}]);}assert.equal(f.sqlite.prepare('SELECT SUM(actual_micro) n FROM ai_requests').get().n,200);assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,0);}finally{f.cleanup();}});
test('multi turn replays only natural same-conversation messages and integrated rollback creates a clean original session',async()=>{const f=await fixture();try{const {consultationId}=await(await f.call({question:'/baseline multi'})).json();await f.call({question:'بشرتي دهنية',consultationId});const d=await(await f.call({question:'وحساسة كمان',consultationId})).json();assert.equal(d.baseline.inputMessageCount,3);assert.deepEqual(f.bodies[1].messages,[{role:'user',content:'بشرتي دهنية'},{role:'assistant',content:'**نص GPT الأصلي**\nسطر آخر بلا قالب JSON.'},{role:'user',content:'وحساسة كمان'}]);const reset=await(await f.call({question:'/baseline integrated',consultationId})).json();assert.match(reset.consultationId,/^v23-/);assert.equal(await f.call({question:'original path',consultationId:reset.consultationId}),null);assert.equal(f.bodies.length,2);}finally{f.cleanup();}});
test('customer/product/image context, another staff, other conversation and Production cannot enter the baseline',async()=>{const f=await fixture();try{assert.equal((await f.call({question:'/baseline single'},'https://production.example')).status,403);assert.equal((await f.call({question:'/baseline single'},base,{id:'unknown',role:'manager'})).status,403);for(const extra of [{customerId:'real'},{productIds:['p']},{visionProposalId:'image'}])assert.equal((await f.call({question:'/baseline single',...extra})).status,403);assert.equal((await f.call({question:'/baseline single 1234567890'})),null);assert.equal((await f.call({question:'/baseline single',customerId:null})).status,200);assert.equal((await f.call({question:'question',consultationId:'pure-multi-00000000-0000-0000-0000-000000000000'})).status,404);assert.equal(f.bodies.length,0);}finally{f.cleanup();}});
test('unknown paid cost retains reservation; known incomplete response settles and never emits a fallback',async()=>{for(const unknown of [true,false]){const f=await fixture();try{const {consultationId}=await(await f.call({question:'/baseline single'})).json();unknown?f.unknown():f.incomplete();const r=await f.call({question:'synthetic',consultationId});assert.equal(r.status,503);const d=await r.json();assert.equal(d.answer,undefined);assert.equal(d.baseline.uncertain,unknown);assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,unknown?5639:0);assert.equal(f.sqlite.prepare('SELECT status FROM ai_requests').get().status,unknown?'uncertain':'settled');}finally{f.cleanup();}}});
test('history uses three whole pairs without summarizing or altering content',()=>{const rows=Array.from({length:5},(_,i)=>[{role:'user',body:'u'+i},{role:'assistant',body:JSON.stringify({answer:'a'+i})}]).flat();assert.deepEqual(baselineMessages('multi','current',rows).map(x=>x.content),['u2','a2','u3','a3','u4','a4','current']);assert.deepEqual(baselineMessages('single','current',rows),[{role:'user',content:'current'}]);});
test('status reports actual owned route without paid dispatch or history mutation after financial expiry',async()=>{const f=await fixture();try{
 const {consultationId}=await(await f.call({question:'/baseline multi'})).json();record.expiresAt=new Date(Date.now()-1).toISOString();
 const d=await(await f.call({question:'/baseline status',consultationId})).json();
 assert.equal(d.consultationId,consultationId);assert.equal(d.baseline.mode,'multi');assert.equal(d.baseline.route,'handlePureBaseline');assert.equal(d.baseline.model,'openai/gpt-4.1-mini');assert.equal(d.baseline.paidAuthorized,false);assert.equal(d.baseline.costMicro,0);
 assert.equal((await f.call({question:'synthetic',consultationId})).status,429);
 const reset=await(await f.call({question:'/baseline integrated',consultationId})).json();assert.equal(reset.baseline.route,'handleAdvisor');
 const integrated=await(await f.call({question:'/baseline status',consultationId:reset.consultationId})).json();assert.equal(integrated.baseline.mode,'integrated');
 assert.equal((await f.call({question:'/baseline status',consultationId},base,{id:'unknown',role:'manager'})).status,403);
 assert.equal((await f.call({question:'/baseline status',consultationId:'pure-multi-00000000-0000-0000-0000-000000000000'})).status,404);
 assert.equal(f.bodies.length,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_requests').get().n,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,0);
 }finally{f.cleanup();}});
test('a new pure conversation starts with no earlier messages; controls do not send to the provider',async()=>{
 const f=await fixture();try{
  const open=async()=>await(await f.call({question:'/baseline multi'})).json();
  const first=await open();
  await f.call({question:'المحادثة القديمة فقط',consultationId:first.consultationId});
  const fresh=await open();
  assert.notEqual(fresh.consultationId,first.consultationId);
  assert.doesNotMatch(fresh.answer,/بدء محادثة جديدة يعيد الوضع إلى INTEGRATED/);
  assert.equal(f.bodies.length,1);
  const exact='  ذلحين أيش يناسبني؟\n بدون ما تكرر السؤال. ';
  const response=await(await f.call({question:exact,consultationId:fresh.consultationId})).json();
  assert.deepEqual(f.bodies[1].messages,[{role:'user',content:exact}]);
  assert.equal(response.answer,'**نص GPT الأصلي**\nسطر آخر بلا قالب JSON.');
  assert.deepEqual([response.claims,response.limitations,response.evidence],[[],[],[]]);
  assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,0);
 }finally{f.cleanup();}
});

test('expiry is separate from cost and makes no provider request',async()=>{
 const f=await fixture();try{
  const {consultationId}=await(await f.call({question:'/baseline single'})).json();
  record.expiresAt=new Date(Date.now()-1).toISOString();
  const r=await f.call({question:'اختبار',consultationId});
  assert.equal((await r.json()).code,'AI_TEST_WINDOW_EXPIRED');
  assert.equal(f.bodies.length,0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM ai_requests').get().n,0);
 }finally{f.cleanup();}
});
test('a provable 5639-micro hold can use a 6000-micro remainder without raising the cap',async()=>{
 const f=await fixture();try{
  const month=new Date().toISOString().slice(0,7);
  f.sqlite.prepare('UPDATE ai_budget SET spent=994000 WHERE month=?').run(month);
  f.sqlite.prepare("INSERT INTO ai_requests(id,staff_id,month,reserved_micro,actual_micro,status) VALUES('prior',?,?,994000,994000,'settled')").run(f.staff.id,month);
  const {consultationId}=await(await f.call({question:'/baseline single'})).json();
  assert.equal((await f.call({question:'اختبار',consultationId})).status,200);
  assert.equal(f.sqlite.prepare("SELECT reserved_micro FROM ai_requests WHERE id!='prior'").get().reserved_micro,5639);
  assert.equal(f.sqlite.prepare('SELECT spent FROM ai_budget').get().spent,994100);
  assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,0);
 }finally{f.cleanup();}
});
test('provider HTTP 429 remains uncertain and no response body or retry leaks',async()=>{
 const f=await fixture();try{
  const {consultationId}=await(await f.call({question:'/baseline single'})).json();
  f.rate();
  const result=await(await f.call({question:'اختبار',consultationId})).json();
  assert.equal(result.code,'PROVIDER_HTTP_429');
  assert.equal(result.baseline.uncertain,true);
  assert.doesNotMatch(JSON.stringify(result),/private provider error body/);
  assert.equal(f.bodies.length,1);
  assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,5639);
 }finally{f.cleanup();}
});
test('an uncertain safe-size hold blocks a competing charge when the remaining budget is too small',async()=>{
 const f=await fixture();try{
  const month=new Date().toISOString().slice(0,7);
  f.sqlite.prepare('UPDATE ai_budget SET spent=994000 WHERE month=?').run(month);
  f.sqlite.prepare("INSERT INTO ai_requests(id,staff_id,month,reserved_micro,actual_micro,status) VALUES('prior',?,?,994000,994000,'settled')").run(f.staff.id,month);
  const {consultationId}=await(await f.call({question:'/baseline single'})).json();
  f.unknown();
  assert.equal((await f.call({question:'اختبار أول',consultationId})).status,503);
  const blocked=await f.call({question:'اختبار آخر',consultationId});
  assert.equal(blocked.status,429);
  assert.equal((await blocked.json()).code,'LOCAL_BUDGET_HELD');
  assert.equal(f.bodies.length,1);
 }finally{f.cleanup();}
});
test('approved Preview account defaults new chats to pure multi and request receipt proves untouched response',async()=>{const f=await fixture();try{
 f.env.PURE_GPT_BASELINE_DEFAULT_MULTI='true';
 const d=await(await f.call({question:'سؤال اصطناعي',productIds:[]})).json();assert.match(d.consultationId,/^pure-multi-/);assert.equal(d.baseline.mode,'multi');
 assert.equal(d.baseline.receipts[0].baselineProof.systemMessages,0);assert.equal(d.baseline.receipts[0].baselineProof.tools,0);assert.equal(d.baseline.receipts[0].baselineProof.pluginsDisabled,true);assert.equal(d.baseline.displayedAnswerSha256,d.baseline.receipts[0].baselineProof.providerTextSha256);
 const other=await(await f.call({question:'محادثة جديدة'})).json();assert.notEqual(other.consultationId,d.consultationId);assert.equal(other.baseline.inputMessageCount,1);
 assert.equal(await f.call({question:'ordinary'},base,{id:'unknown',role:'manager'}),null);
 assert.equal((await f.call({question:'ordinary',customerId:'real'})).status,403);
 }finally{f.cleanup();}});
