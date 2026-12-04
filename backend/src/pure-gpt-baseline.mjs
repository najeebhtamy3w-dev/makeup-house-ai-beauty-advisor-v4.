import {financialErrorCode,reservationBlock,windowBlock} from './advisor-budget-diagnostics.mjs';
import {verifyProviderRequestBudget} from './provider-request-budget.mjs';
import {authenticate} from './auth.mjs';
// Isolated ablation path. No imports from advisor, routing, RAG, agent, science,
// knowledge, research or persistent customer-memory modules. Never Production.
import {testWindowAllowsInput,testWindowCurrent,testWindowRecord,sha256} from './provider-test-window.mjs';
import {guardedProviderTransport,lifetimeBudgetCondition} from './provider-dispatch.mjs';
import {observeAdvisorSpend,settleAdvisorSpend} from './advisor-spend.mjs';
import {redactContact} from './privacy.mjs';
const origin='https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev';
const json=(b,s=200)=>Response.json(b,{status:s,headers:{'Cache-Control':'no-store'}});
const modeOf=id=>typeof id==='string'?id.match(/^pure-(single|multi)-[a-f0-9-]{36}$/)?.[1]:undefined;
const envelope=(answer,id,extra={})=>({answer,consultationId:id,productIds:[],claims:[],limitations:[],evidence:[],availability:[],...extra});
async function inputBody(request){
 const reader=request.body?.getReader();if(!reader)return null;let size=0,text='';const d=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return null;}text+=d.decode(value,{stream:true});}return JSON.parse(text+d.decode());}catch{return null;}finally{reader.releaseLock();}
}
export function baselineMessages(mode,question,rows=[]){
 // Keep complete natural turns only. No compression, summaries or rewriting.
 const pairs=[];
 for(let i=0;i<rows.length;i+=2){
  if(rows[i]?.role!=='user'||rows[i+1]?.role!=='assistant')throw Error('Invalid baseline history');
  const prior=JSON.parse(rows[i+1].body);
  if(typeof rows[i].body!=='string'||typeof prior.answer!=='string')throw Error('Invalid baseline history');
  pairs.push([{role:'user',content:rows[i].body},{role:'assistant',content:prior.answer}]);
 }
 let messages=[...(mode==='multi'?pairs.slice(-3).flat():[]),{role:'user',content:question}];
 while(messages.length>1&&JSON.stringify(messages).length>24000)messages=messages.slice(2);
 if(JSON.stringify(messages).length>24000)throw Error('Baseline context too large');
 return messages;
}
export async function handlePureBaseline(request,env,staff,fetcher){
 const input=await inputBody(request.clone());
 const command=typeof input?.question==='string'?input.question.trim().match(/^\/baseline (single|multi|integrated|status)$/):null;
 const defaultMulti=env.PURE_GPT_BASELINE_DEFAULT_MULTI==='true'&&env.PURE_GPT_BASELINE_ENABLED==='true'&&new URL(request.url).origin===origin&&testWindowRecord.generalStaffIds?.includes(staff.id)&&staff.role==='manager'&&input?.consultationId===undefined;
 const mode=modeOf(input?.consultationId)??(defaultMulti?'multi':undefined);
 if(!command&&!mode)return null;
 if(env.PURE_GPT_BASELINE_ENABLED!=='true'||new URL(request.url).origin!==origin||env.OPENROUTER_MODEL!=='openai/gpt-4.1-mini')return json({error:'Baseline is available only in the approved Preview'},403);
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(!input||typeof input.question!=='string'||!input.question.trim()||input.question.length>2000||Object.keys(input).some(k=>!['question','productIds','customerId','consultationId','visionProposalId'].includes(k)))return json({error:'Invalid baseline input'},400);
 if(input.customerId!=null||input.visionProposalId!==undefined||input.productIds!==undefined&&(!Array.isArray(input.productIds)||input.productIds.length))return json({error:'Baseline excludes customer profiles, products and images'},403);
 if(redactContact(input.question)!==input.question)return json({error:'Use synthetic text without contact details'},400);
 const scopedEnv={...env,AI_RUNTIME_ORIGIN:origin,AI_RUNTIME_TEST_SCOPE:true,AI_BASELINE_REQUEST:true};
 // Nonbillable controls retain identity/scope checks, but never renew financial authority.
 if(command){
  if(!testWindowRecord.generalStaffIds?.includes(staff.id))return json({error:'Outside authorized test scope'},403);
 }else{
  if(!testWindowCurrent(scopedEnv))return json({error:'AI test authorization expired or unavailable',code:windowBlock(scopedEnv)??'AI_TEST_AUTHORIZATION_UNAVAILABLE',expiresAt:testWindowRecord.expiresAt},429);
  if(!await testWindowAllowsInput(scopedEnv,staff,{question:input.question}))return json({error:'Outside authorized test scope'},403);
 }
 let session;
 if(input.consultationId!==undefined){
  session=await env.DB.prepare('SELECT id,customer_id,product_ids_json FROM consultations WHERE id=? AND staff_id=?').bind(input.consultationId,staff.id).first();
  if(!session||session.customer_id!==null||session.product_ids_json!=='[]')return json({error:'Baseline conversation not found'},404);
 }
 if(command){
  const status=command[1]==='status',target=status?(modeOf(session?.id)??(defaultMulti?'multi':'integrated')):command[1];
  const active=target==='integrated'?'INTEGRATED':'PURE_GPT_BASELINE / '+target.toUpperCase();
  const route=target==='integrated'?'handleAdvisor':'handlePureBaseline';
  const paidAuthorized=testWindowCurrent(scopedEnv);
  const detail={control:true,mode:target,model:env.OPENROUTER_MODEL,route,costMicro:0,paidAuthorized,authorizationExpiresAt:testWindowRecord.expiresAt};
  const description=`الوضع الفعلي: ${active}\nالنموذج المهيأ: ${env.OPENROUTER_MODEL}\nمسار الخادم: ${route}\nنافذة الاختبار: ${paidAuthorized?'سارية؛ تبقى فحوص الميزانية إلزامية':'منتهية أو غير متاحة؛ الإرسال المدفوع متوقف'}\nرسالة تحكم فقط — لا استدعاء GPT ولا تكلفة. يحدد التطبيق مسار المحادثة الجديدة؛ لا ينتقل سياق المحادثة القديمة.`;
  if(status&&session)return json(envelope(description,session.id,{baseline:detail}));
  const id=(target==='integrated'?'v23-':'pure-'+target+'-')+crypto.randomUUID();
  await env.DB.prepare('INSERT INTO consultations(id,staff_id,product_ids_json) VALUES(?,?,?)').bind(id,staff.id,'[]').run();
  // Control acknowledgement, never presented as a GPT-generated answer.
  return json(envelope(description,id,{baseline:detail}));
 }
 if(!session&&defaultMulti){
  const id='pure-multi-'+crypto.randomUUID();
  await env.DB.prepare('INSERT INTO consultations(id,staff_id,product_ids_json) VALUES(?,?,?)').bind(id,staff.id,'[]').run();
  session={id,customer_id:null,product_ids_json:'[]'};
 }
 if(!session)return json({error:'Baseline conversation not found'},404);
 let rows=[];
 if(mode==='multi'){
  const history=await env.DB.prepare('SELECT role,body FROM messages WHERE consultation_id=? ORDER BY created_at DESC,rowid DESC LIMIT 6').bind(session.id).all();rows=history.results.reverse();
 }
 let messages;try{messages=baselineMessages(mode,input.question,rows);}catch{return json({error:'Baseline history unavailable'},409);}
 const limit=Math.floor(Number(env.AI_REQUEST_RESERVE_MICRO)/2);
 if(!Number.isSafeInteger(limit)||limit<1||limit>1000000||env.AI_ENABLED!=='true')return json({error:'Baseline budget or runtime unavailable',code:'LOCAL_BUDGET_UNAVAILABLE'},503);
 // Preflight is read-only. Claim only the exact verified safe upper bound of
 // this single request (not a guessed input token count or the configured maximum).
 let plan;
 try{plan=await verifyProviderRequestBudget(scopedEnv,{plainMessages:messages,maxOutputTokens:1024},{reservedMicro:limit,fetcher:fetcher??fetch});}
 catch(error){const code=financialErrorCode(error);return json({error:'Baseline budget preflight blocked',code:code??'PROVIDER_PREFLIGHT_UNAVAILABLE'},code?429:503);}
 if(!plan.paidCallAllowed)return json({error:'Baseline paid authorization unavailable',code:windowBlock(scopedEnv)??'PROVIDER_PREFLIGHT_UNAVAILABLE'},429);
 const cap=Math.max(1,plan.worstCaseMicro);
 if(!testWindowCurrent(scopedEnv))return json({error:'AI test window closed',code:windowBlock(scopedEnv)??'AI_TEST_AUTHORIZATION_UNAVAILABLE'},429);
 const id=crypto.randomUUID(),month=new Date().toISOString().slice(0,7);
 const reserved=await env.DB.batch([
  env.DB.prepare(`INSERT INTO ai_requests(id,staff_id,month,reserved_micro,status) SELECT ?,?,?,?,'uncertain' FROM ai_budget WHERE month=? AND spent+reserved+?<=limit_micro AND ${lifetimeBudgetCondition}`).bind(id,staff.id,month,cap,month,cap,cap),
  env.DB.prepare("UPDATE ai_budget SET reserved=reserved+? WHERE month=? AND EXISTS(SELECT 1 FROM ai_requests WHERE id=? AND status='uncertain')").bind(cap,month,id)
 ]);
 if(reserved.some(r=>r.meta.changes!==1))return json({error:'AI budget unavailable',code:await reservationBlock(env.DB,month,cap),requiredMicro:cap},429);
 const authorize=async()=>{const current=await authenticate(request,env.DB);return current?.id===staff.id&&current.role==='manager'&&testWindowCurrent(scopedEnv)&&!!await env.DB.prepare("SELECT 1 AS ok FROM consultations c JOIN staff s ON s.id=c.staff_id WHERE c.id=? AND c.staff_id=? AND c.customer_id IS NULL AND c.product_ids_json='[]' AND s.active=1").bind(session.id,staff.id).first();};
 const receipts=[],meter=observeAdvisorSpend(guardedProviderTransport(scopedEnv,{cap,authorize,fetcher:fetcher??fetch,onReceipt:r=>receipts.push(r)}));
 const reservation={id,month,cap};let settled=false;
 try{
  const response=await meter.transport('https://openrouter.ai/api/v1/chat/completions',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.OPENROUTER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:env.OPENROUTER_MODEL,messages,max_tokens:1024}),signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Error('Baseline provider unavailable');
  const data=await response.json();if(!data.error)meter.onUsage(data.usage);
  const actual=meter.knownWithin(cap);if(actual===null)throw Error('Unknown baseline cost');
  settled=await settleAdvisorSpend(env.DB,reservation,actual);if(!settled)return json({error:'Settlement verification required',code:'SETTLEMENT_VERIFICATION_REQUIRED'},503);
  const choice=data.choices?.[0],text=choice?.message?.content;
  if(data.error||choice?.finish_reason!=='stop'||typeof text!=='string'||!text.trim()||choice.message.tool_calls?.length)throw Error('Incomplete baseline response');
  if(!await authorize())return json({error:'Baseline authorization changed'},409);
  const result=envelope(text,session.id,{requestId:id,baseline:{mode,outputTokenLimit:1024,inputMessageCount:messages.length,systemMessages:0,tools:0,model:data.model,receipts,actualMicro:actual,rawText:true,displayedAnswerSha256:await sha256(text)}});
  const guard="EXISTS(SELECT 1 FROM consultations WHERE id=? AND staff_id=? AND customer_id IS NULL AND product_ids_json='[]')";
  const writes=await env.DB.batch([
   env.DB.prepare("INSERT INTO messages(id,consultation_id,role,body) SELECT ?,?,'user',? WHERE "+guard).bind(crypto.randomUUID(),session.id,input.question,session.id,staff.id),
   env.DB.prepare("INSERT INTO messages(id,consultation_id,role,body) SELECT ?,?,'assistant',? WHERE "+guard).bind(crypto.randomUUID(),session.id,JSON.stringify({answer:text,claims:[],limitations:[]}),session.id,staff.id)
  ]);
  if(writes.some(r=>r.meta.changes!==1))return json({error:'Baseline context changed'},409);
  return json(result);
 }catch(error){
  const known=meter.knownWithin(cap);
  if(!settled&&known!==null)settled=await settleAdvisorSpend(env.DB,reservation,known);
  return json({error:'Baseline request unavailable',code:financialErrorCode(error)??(known===null?'PROVIDER_COST_UNCERTAIN':!settled?'SETTLEMENT_VERIFICATION_REQUIRED':windowBlock(scopedEnv)??'BASELINE_REQUEST_UNAVAILABLE'),requestId:id,baseline:{mode,receipts,actualMicro:known,settled,uncertain:known===null}},503);
 }
}
