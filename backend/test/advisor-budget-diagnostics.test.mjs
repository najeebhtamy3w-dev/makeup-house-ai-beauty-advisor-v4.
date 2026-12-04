import test from 'node:test';
import assert from 'node:assert/strict';
import {advisorBudgetSnapshot,localBudgetReason} from '../src/advisor-budget-diagnostics.mjs';
import {handleBudgetStatus} from '../src/budget-status.mjs';
import {sha256,testWindowRecord as record} from '../src/provider-test-window.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';

test('atomic ledger snapshot distinguishes held funds, exhaustion, oversize and reconciliation',async()=>{
 const {DB,sqlite}=sqliteFixture(),month='2026-12';
 sqlite.prepare("INSERT INTO staff VALUES('owner','manager',1)").run();
 sqlite.prepare("INSERT INTO ai_budget(month,limit_micro,spent,reserved) VALUES(?,1000000,400000,100000)").run(month);
 const insert=sqlite.prepare("INSERT INTO ai_requests(id,staff_id,month,reserved_micro,actual_micro,status) VALUES(?,'owner',?,?,?,?)");
 insert.run('one',month,400000,400000,'settled');insert.run('two',month,100000,null,'uncertain');
 const snapshot=()=>advisorBudgetSnapshot(DB,month);
 let r=await snapshot();
 assert.equal(localBudgetReason(r,500000),null);
 assert.equal(localBudgetReason(r,550000),'LOCAL_BUDGET_HELD');
 assert.equal(localBudgetReason(r,700000),'LOCAL_WORST_CASE_EXCEEDS_BALANCE');
 sqlite.exec('UPDATE ai_budget SET reserved=99999');
 assert.equal(localBudgetReason(await snapshot(),1),'LOCAL_BUDGET_RECONCILIATION_REQUIRED');
 sqlite.exec("UPDATE ai_requests SET actual_micro=1000000,reserved_micro=1000000 WHERE id='one';DELETE FROM ai_requests WHERE id='two';UPDATE ai_budget SET spent=1000000,reserved=0;");
 assert.equal(localBudgetReason(await snapshot(),1),'LOCAL_BUDGET_EXHAUSTED');
});

test('Preview manager diagnostics remain readable after expiry and never leak others’ row details',async(t)=>{
 const originalHash=record.keyHash; t.after(()=>{record.keyHash=originalHash;});record.keyHash=await sha256('synthetic-secret');
 const {DB,sqlite}=sqliteFixture(),month=new Date().toISOString().slice(0,7);
 sqlite.exec("INSERT INTO staff VALUES('owner','manager',1),('other','manager',1)");
 sqlite.prepare("INSERT INTO ai_budget(month,limit_micro,spent,reserved) VALUES(?,1000000,20,100)").run(month);
 const ins=sqlite.prepare("INSERT INTO ai_requests(id,staff_id,month,reserved_micro,actual_micro,status) VALUES(?,?,?,?,?,?)");
 ins.run('private-owner','owner',month,30,20,'settled');ins.run('private-other','other',month,100,null,'uncertain');
 const url=new URL(record.origin+'/v1/runtime/ai-financial-diagnostics');
 const env={AI_RUNTIME_ORIGIN:record.origin,AI_TEST_WINDOW_ID:record.id,OPENROUTER_MODEL:record.model,OPENROUTER_API_KEY:'synthetic-secret',DB,AI_REQUEST_RESERVE_MICRO:'900000'};
 let calls=0;
 const fetcher=async url=>{
  calls++;assert.equal(url,'https://openrouter.ai/api/v1/key');
  return Response.json({data:{limit:1,limit_remaining:0.99995,usage:0.00005,limit_reset:null,include_byok_in_limit:true}});
 };
 assert.equal((await handleBudgetStatus(new Request(url),env,{id:'owner',role:'employee'},url,fetcher)).status,403);
 assert.equal((await handleBudgetStatus(new Request(url),{...env,AI_RUNTIME_ORIGIN:'https://elsewhere.test'},{id:'owner',role:'manager'},url,fetcher)).status,403);
 assert.equal(calls,0);
 const d=await(await handleBudgetStatus(new Request(url),env,{id:'owner',role:'manager'},url,fetcher)).json();
 assert.equal(calls,1);
 assert.equal(d.lifetime.spentMicro,20);assert.equal(d.lifetime.reservedMicro,100);assert.equal(d.lifetime.remainingMicro,999880);
 assert.equal(d.providerUsageMinusLocalMicro,30);assert.equal(d.recent.length,1);assert.equal(d.recent[0].actual_micro,20);
 assert.doesNotMatch(JSON.stringify(d),/synthetic-secret|private-owner|private-other/);
 const offline=await(await handleBudgetStatus(new Request(url),env,{id:'owner',role:'manager'},url,async()=>new Response('',{status:401}))).json();
 assert.equal(offline.provider,null);assert.equal(offline.lifetime.spentMicro,20);
 const unmatched=await(await handleBudgetStatus(new Request(url),{...env,OPENROUTER_API_KEY:'other-test-key'},{id:'owner',role:'manager'},url,fetcher)).json();
 assert.equal(unmatched.approvedKeyMatched,false);assert.equal(unmatched.providerUsageMinusLocalMicro,null);
});
