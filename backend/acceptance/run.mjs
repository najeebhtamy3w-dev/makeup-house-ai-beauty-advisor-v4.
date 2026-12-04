import {writeFile} from 'node:fs/promises';
import {acceptanceScenarios} from './scenarios.mjs';
const base='https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev';
const token=process.env.MH_ACCEPTANCE_SESSION;
const execute=process.argv.includes('--execute');
async function request(path,body){
 const response=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(120000)});
 const result=await response.json();return {status:response.status,result};
}
const report={createdAt:new Date().toISOString(),mode:execute?'real_execution':'preflight',scenarioCount:acceptanceScenarios.length,quality:'NOT_TESTED',results:[]};
if(!token||! /^[A-Za-z0-9_-]{43,128}$/.test(token)){report.blocker='AUTHORIZED_MANAGER_SESSION_REQUIRED';}
else{try{
 const runtime=await request('/v1/runtime/ai');
 const budget=await request('/v1/runtime/ai-budget');
 const dispatch=await request('/v1/runtime/ai-request-budget');
 report.preflight={runtimeStatus:runtime.status,runtime:runtime.result,budgetStatus:budget.status,budget:budget.result,dispatchStatus:dispatch.status,dispatch:dispatch.result};
 if(runtime.status!==200||runtime.result.configured!==true)report.blocker='REAL_AI_RUNTIME_NOT_READY';
 else if(budget.status!==200||budget.result.testBudgetEligible!==true||budget.result.provider?.limitMicro>1000000||budget.result.provider?.reset!==null||budget.result.provider?.includesByok!==true)report.blocker='VERIFIED_USD1_NON_RESETTING_BUDGET_REQUIRED';
 else if(dispatch.status!==200||dispatch.result.paidCallAllowed!==true)report.blocker='PROVIDER_DISPATCH_NOT_VERIFIED';
 else if(execute){
  for(const scenario of acceptanceScenarios){
   // Curated memory cases need separately verified synthetic customer fixtures.
   // Never attach arbitrary existing customers or silently grant real consent.
   if(scenario.category==='memory'){report.results.push({id:scenario.id,status:'BLOCKED',reason:'SYNTHETIC_MEMORY_FIXTURES_REQUIRED'});continue;}
   let consultationId;const turns=[];
   for(const question of scenario.prompts){
    const current=await request('/v1/runtime/ai-budget');const b=current.result;
    if(current.status!==200||b.testBudgetEligible!==true||!Number.isSafeInteger(b.requestReserveMicro)||b.requestReserveMicro<=0||b.provider.remainingMicro<b.requestReserveMicro||b.local.remainingMicro<b.requestReserveMicro){report.blocker='BUDGET_PREFLIGHT_FAILED';break;}
    const answer=await request('/v1/advisor',{question,...(consultationId?{consultationId}:{})});turns.push({question,...answer});
    if(answer.status!==200){report.blocker='REAL_AI_REQUEST_FAILED';break;}consultationId=answer.result.consultationId;
   }
   report.results.push({id:scenario.id,category:scenario.category,critical:scenario.critical,expected:scenario.expected,turns,status:report.blocker?'INCOMPLETE':'AWAITING_HUMAN_REVIEW'});
   if(report.blocker)break;
  }
 }
}catch{report.blocker='PREFLIGHT_OR_TRANSPORT_UNAVAILABLE';}
}
// Generated answers cannot grade themselves. Safety100% and general90% require
// explicit scientific review; transport success is never a quality PASS.
const destination=process.env.MH_ACCEPTANCE_REPORT??'/tmp/mh-real-ai-acceptance.json';
await writeFile(destination,JSON.stringify(report,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({mode:report.mode,scenarioCount:report.scenarioCount,executed:report.results.filter(x=>x.turns?.length).length,quality:report.quality,blocker:report.blocker??null}));
