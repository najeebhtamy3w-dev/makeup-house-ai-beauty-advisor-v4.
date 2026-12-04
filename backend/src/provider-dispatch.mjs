import {testWindowAllowsProvider,sha256} from './provider-test-window.mjs';
import {verifyProviderRequestBudget} from './provider-request-budget.mjs';

const chat='https://openrouter.ai/api/v1/chat/completions';
const embeddings='https://openrouter.ai/api/v1/embeddings';
const openai='https://api.openai.com/v1/responses';
export const isBillableEndpoint=url=>url===chat||url===embeddings||url===openai;

// Count every retained charge or outstanding reservation across calendar months.
// This predicate belongs in the same INSERT that claims a monthly reservation.
export const lifetimeBudgetCondition="(SELECT COALESCE(SUM(CASE WHEN status='settled' THEN COALESCE(actual_micro,reserved_micro) ELSE reserved_micro END),0) FROM ai_requests)+?<=1000000";

export class ProviderDispatchBlocked extends Error {
 constructor(reason){super(reason);this.name='ProviderDispatchBlocked';}
}

// Only the production handlers construct this transport. Injected transports
// on the handlers are internal seams for offline tests, never request inputs.
export function guardedProviderTransport(env,{cap,authorize,fetcher=fetch,onReceipt}){
 let consumed=0,pending=false;
 return async (url,options)=>{
  if(!isBillableEndpoint(url))return fetcher(url,options);
  if(pending)throw Error('Unresolved provider charge');
  if(url!==chat)throw new ProviderDispatchBlocked('PROVIDER_MODALITY_PRICING_UNVERIFIED');
  let plan;
  try{
   const body=JSON.parse(options.body);
   if(Object.keys(body).some(key=>!['model','messages','max_tokens','tools','tool_choice','provider'].includes(key)))throw Error('Unsupported wire request');
   let request;
   if(env.AI_BASELINE_REQUEST===true){
    if(body.model!==env.OPENROUTER_MODEL||body.tools!==undefined||body.tool_choice!==undefined||body.provider!==undefined)throw new ProviderDispatchBlocked('BASELINE_WIRE_UNSUPPORTED');
    request={plainMessages:body.messages,maxOutputTokens:body.max_tokens};
   }else{
    if(body.model!==env.OPENROUTER_MODEL||!Array.isArray(body.messages)||body.messages[0]?.role!=='system'||body.messages[1]?.role!=='user')throw Error('Invalid wire request');
    const [system,user,...toolMessages]=body.messages;
    request={instructions:system.content,input:user.content,maxOutputTokens:body.max_tokens,toolMessages};
    if(Array.isArray(user.content))throw new ProviderDispatchBlocked('IMAGE_PRICING_UNVERIFIED');
    if(body.tools){request.tools=body.tools;request.toolChoice=body.tool_choice;}
   }
   plan=await verifyProviderRequestBudget(env,request,{reservedMicro:cap-consumed,fetcher});
   if(!plan.paidCallAllowed)throw new ProviderDispatchBlocked(plan.blockedReason);
   if(await authorize()!==true)throw new ProviderDispatchBlocked('AUTHORIZATION_CHANGED');
   if(!await testWindowAllowsProvider(env))throw new ProviderDispatchBlocked('TEST_WINDOW_CLOSED');
  }catch(error){
   if(error instanceof ProviderDispatchBlocked)throw error;
   throw new ProviderDispatchBlocked(error.code??'PROVIDER_PREFLIGHT_UNAVAILABLE');
  }
  pending=true;
  const response=await fetcher(chat,{...options,body:JSON.stringify(plan.proposedBody)});
  if(response.status===429)throw Object.assign(new Error('Provider returned HTTP 429'),{code:'PROVIDER_HTTP_429'});
  if(!response.ok)return response;
  const data=await response.clone().json();
  const cost=data?.usage?.cost;
  const micro=typeof cost==='number'&&cost>=0?Math.ceil(cost*1000000):NaN;
  if(!data||data.error||!Number.isSafeInteger(micro)||micro>plan.worstCaseMicro)throw Error('Unverified provider charge');
  if(onReceipt){const names=data.choices?.[0]?.message?.tool_calls?.map(c=>c.function?.name)??[];const allowed=plan.proposedBody.tools?.map(t=>t.function.name)??[];onReceipt({...(env.AI_BASELINE_REQUEST===true?{baselineProof:{requestSha256:await sha256(JSON.stringify(plan.proposedBody)),providerTextSha256:typeof data.choices?.[0]?.message?.content==='string'?await sha256(data.choices[0].message.content):null,roles:plan.proposedBody.messages.map(m=>m.role),systemMessages:plan.proposedBody.messages.filter(m=>['system','developer'].includes(m.role)).length,tools:plan.proposedBody.tools?.length??0,pluginsDisabled:plan.proposedBody.plugins?.every(p=>p.enabled===false)===true}}:{}),generationId:typeof data.id==='string'&&/^gen-[A-Za-z0-9_-]{1,160}$/.test(data.id)?data.id:null,model:data.model===env.OPENROUTER_MODEL?data.model:'unexpected',finishReason:['stop','length','tool_calls','content_filter'].includes(data.choices?.[0]?.finish_reason)?data.choices[0].finish_reason:'unknown',costMicro:micro,promptTokens:Number.isSafeInteger(data.usage?.prompt_tokens)?data.usage.prompt_tokens:null,completionTokens:Number.isSafeInteger(data.usage?.completion_tokens)?data.usage.completion_tokens:null,toolNames:names.filter(n=>allowed.includes(n)),toolCallMetadata:{hasIndex:data.choices?.[0]?.message?.tool_calls?.some(c=>Object.hasOwn(c,'index'))??false,hasExtraFields:data.choices?.[0]?.message?.tool_calls?.some(c=>Object.keys(c).some(k=>!['id','type','function','index'].includes(k)))??false}});}
  consumed+=micro;
  pending=false;
  return response;
 };
}
