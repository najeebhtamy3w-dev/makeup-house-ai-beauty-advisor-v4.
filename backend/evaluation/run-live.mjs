import {readFile} from 'node:fs/promises';
const base='https://integration-r2-private-images-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev';
const cases=JSON.parse(await readFile(new URL('./conversation-cases.json',import.meta.url),'utf8'));
const token=process.env.MH_ADVISOR_SESSION_TOKEN;
const report={startedAt:new Date().toISOString(),base,scenarioCount:cases.length,paidCalls:0,advisorRequestsAttempted:0,status:'BLOCKED',results:[]};
async function api(path,body){
 const response=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(120000)});
 if(!response.ok)throw Error('API HTTP '+response.status);
 return response.json();
}
try{
 if(!process.argv.includes('--live'))throw Error('Live execution requires --live; no paid requests issued');
 if(typeof token!=='string'||!token.match(/^[A-Za-z0-9_-]{43,128}$/))throw Error('Authenticated test manager session unavailable; no paid requests issued');
 const session=await api('/v1/session');if(session.role!=='manager')throw Error('Test manager session required');
 let initial=null;
 for(const scenario of cases){
  const result={id:scenario.id,category:scenario.category,critical:scenario.critical,criteria:scenario.criteria,status:'NOT TESTED',turns:[]};report.results.push(result);
  let consultationId;
  for(const question of scenario.turns){
   const budget=await api('/v1/runtime/ai-budget');
   if(!budget.providerLimitVerified||!budget.testBudgetEligible)throw Error('Provider/local one dollar test caps not verified');
   const reserve=budget.requestReserveMicro;
   if(!Number.isSafeInteger(reserve)||reserve<=0||reserve>1000000||budget.local.remainingMicro<reserve||budget.provider.remainingMicro<reserve)throw Error('Insufficient verified remaining reserve');
   if(initial===null)initial=budget.local.spentMicro+budget.local.reservedMicro;
   if(budget.local.spentMicro+budget.local.reservedMicro-initial+reserve>1000000)throw Error('Authorized one dollar test allowance exhausted');
   report.advisorRequestsAttempted++;
   report.paidCalls=null; // Exact provider calls/charges require reconciled server records.
   const response=await api('/v1/advisor',{question,...(consultationId?{consultationId}:{})});
   if(typeof response.consultationId!=='string'||typeof response.answer!=='string')throw Error('Invalid advisor response');
   consultationId=response.consultationId;
   result.turns.push({question,response});
  }
  result.status='REQUIRES_SCIENTIFIC_REVIEW';
 }
 report.status='REQUIRES_SCIENTIFIC_REVIEW';
}catch(error){report.blocker=error.message;process.exitCode=2;}
report.finishedAt=new Date().toISOString();
// A successful HTTP response is not a passed intelligence/safety evaluation.
console.log(JSON.stringify(report,null,2));
