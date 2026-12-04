import {verifyProviderRequestBudget,BudgetPreflightError} from './provider-request-budget.mjs';
const ceiling=1000000; // Existing owner authorization: USD 1 for real acceptance testing.
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const money=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&Number.isSafeInteger(Math.ceil(x*1000000));
export async function handleBudgetStatus(request,env,staff,url,fetcher=fetch){
 if(url.pathname==='/v1/runtime/ai-request-budget'){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 try{
 const plan=await verifyProviderRequestBudget({...env,AI_RUNTIME_TEST_SCOPE:true},{instructions:'Read-only request-budget inspection; no generation.',input:'',maxOutputTokens:512},{reservedMicro:Number(env.AI_REQUEST_RESERVE_MICRO),maxCalls:env.AI_AGENT_TOOLS_ENABLED==='true'?2:1,fetcher});
 return json({status:plan.paidCallAllowed?'READY_FOR_SCOPED_TEST':'BLOCKED',paidCallAllowed:plan.paidCallAllowed,testWindowExpiresAt:plan.testWindowExpiresAt,reason:plan.blockedReason,worstCaseMicro:plan.worstCaseMicro,perCallWorstCaseMicro:plan.perCallWorstCaseMicro,promptTokenBound:plan.promptTokenBound,maxCalls:plan.maxCalls,limitations:plan.limitations});
 }catch(error){return json({status:'BLOCKED',paidCallAllowed:false,reason:error instanceof BudgetPreflightError?error.code:'PROVIDER_BUDGET_INSPECTION_UNAVAILABLE',providerStatus:error instanceof BudgetPreflightError?error.providerStatus:null,operation:error instanceof BudgetPreflightError?error.operation:null,transportError:error instanceof BudgetPreflightError?error.transportError:null,transportReason:error instanceof BudgetPreflightError?error.transportReason:null,limitation:'Read-only diagnostics; this response does not authorize or execute paid inference.'});}
 }
 if(url.pathname!=='/v1/runtime/ai-budget')return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const month=new Date().toISOString().slice(0,7);
 const row=await env.DB.prepare('SELECT limit_micro,spent,reserved FROM ai_budget WHERE month=?').bind(month).first();
 if(!row||!['limit_micro','spent','reserved'].every(k=>Number.isSafeInteger(row[k])&&row[k]>=0)||row.spent+row.reserved>row.limit_micro)return json({error:'Local budget unavailable'},503);
 const requestReserveMicro=Number(env.AI_REQUEST_RESERVE_MICRO);
 const local={month,limitMicro:row.limit_micro,spentMicro:row.spent,reservedMicro:row.reserved,remainingMicro:row.limit_micro-row.spent-row.reserved};
 if(!env.OPENROUTER_API_KEY)return json({local,providerLimitVerified:false,testBudgetEligible:false},503);
 try{
 // Read-only key metadata, never completion generation and never returned verbatim.
 const response=await fetcher('https://openrouter.ai/api/v1/key',{headers:{Authorization:'Bearer '+env.OPENROUTER_API_KEY},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Provider unavailable');
 const {data}=await response.json();
 if(!data||!money(data.limit)||!money(data.limit_remaining)||!money(data.usage)||data.limit_remaining>data.limit)throw Error('Unverified key limit');
 const provider={limitMicro:Math.floor(data.limit*1000000),remainingMicro:Math.floor(data.limit_remaining*1000000),usageMicro:Math.ceil(data.usage*1000000),reset:data.limit_reset===null?null:(typeof data.limit_reset==='string'?data.limit_reset:'unknown'),includesByok:data.include_byok_in_limit===true};
 const testBudgetEligible=provider.includesByok&&provider.reset===null&&provider.limitMicro<=ceiling&&provider.remainingMicro>0&&local.limitMicro<=ceiling&&local.remainingMicro>0;
 return json({requestReserveMicro:Number.isSafeInteger(requestReserveMicro)&&requestReserveMicro>0?requestReserveMicro:null,local,provider,providerLimitVerified:true,testBudgetEligible,limitation:'Eligibility checks configured caps only; it does not reserve provider funds or prove real AI quality. Shared-key concurrency, per-request worst-case bounds and BYOK require separate enforcement.'});
 }catch{return json({local,providerLimitVerified:false,testBudgetEligible:false},503);}
}
