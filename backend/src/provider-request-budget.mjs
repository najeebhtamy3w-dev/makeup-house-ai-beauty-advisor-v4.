import {disabledTestPlugins,testWindowAllowsProvider,testWindowRecord} from './provider-test-window.mjs';
// Server-only, read-only preflight. This module NEVER generates, reserves funds,
// changes provider limits, or substitutes character counts for tokenization.
// Integration MUST use returned body verbatim, reserve worstCaseMicro atomically,
// refresh before every paid call, and keep uncertain-call reservations. Metadata
// is not a provider-side reservation; shared-key in-flight overshoot remains a
// provider limitation. No key/account identity is returned; the server-only body
// contains the original consultation and must never be exposed as telemetry.
// Primary contracts:
// https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key
// https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model
// https://openrouter.ai/docs/guides/routing/provider-selection
// https://openrouter.ai/docs/api/api-reference/byok/list-byok-keys
const CEILING=1000000, SCALE=10n**18n;
const fail=(code,details)=>{throw new BudgetPreflightError(code,details);};
export class BudgetPreflightError extends Error{
 constructor(code,details={}){super(code);this.name='BudgetPreflightError';this.code=code;this.providerStatus=Number.isInteger(details.status)&&details.status>=100&&details.status<=599?details.status:null;this.operation=['key_metadata','management_identity','byok_configuration','model_endpoints'].includes(details.operation)?details.operation:null;this.transportError=['TypeError','AbortError','TimeoutError','Error'].includes(details.transportError)?details.transportError:null;this.transportReason=['TIMEOUT_API_UNAVAILABLE','HEADER_REJECTED','REDIRECT_REJECTED','ILLEGAL_INVOCATION','NETWORK_FETCH_FAILED'].includes(details.transportReason)?details.transportReason:null;}
}
const integer=(n,min=1,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function decimal(value){
 // Reject imprecise numbers/exponents and unsupported pricing formats, not round down.
 if(typeof value!=='string'||!/^\d{1,12}(?:\.\d{1,18})?$/.test(value))fail('PRICING_UNVERIFIED');
 const [whole,fraction='']=value.split('.');return BigInt(whole)*SCALE+BigInt(fraction.padEnd(18,'0'));
}
function money(n,round){
 if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.ceil(n*CEILING)))fail('KEY_BUDGET_UNVERIFIED');
 return round(n*CEILING);
}
function priceCap(n){
 // USD per million: round UP to a millidollar, then verify the exact JSON
 // decimal sent to OpenRouter is at least the advertised price. The bound
 // below uses that identical wire value with integer arithmetic.
 const milli=(n*1000000000n+SCALE-1n)/SCALE;
 if(milli>1000000000n)fail('PRICING_UNVERIFIED');
 const value=Number(milli)/1000;
 if(decimal(String(value))<n*1000000n)fail('PRICING_UNVERIFIED');
 return String(value);
}
async function read(path,key,fetcher,operationOverride){
 try{
 const r=await fetcher('https://openrouter.ai/api/v1/'+path,{method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)fail('PROVIDER_METADATA_UNAVAILABLE',{status:r.status,operation:operationOverride??(path==='key'?'key_metadata':path.startsWith('byok?')?'byok_configuration':'model_endpoints')});
 try{return await r.json();}catch{fail('PROVIDER_METADATA_INVALID_RESPONSE',{status:r.status,operation:operationOverride??(path==='key'?'key_metadata':path.startsWith('byok?')?'byok_configuration':'model_endpoints')});}
 }catch(error){if(error instanceof BudgetPreflightError)throw error;const message=typeof error?.message==='string'?error.message:'';const transportReason=/AbortSignal\.timeout/.test(message)?'TIMEOUT_API_UNAVAILABLE':/header/i.test(message)?'HEADER_REJECTED':/redirect/i.test(message)?'REDIRECT_REJECTED':/illegal invocation/i.test(message)?'ILLEGAL_INVOCATION':/fetch failed/i.test(message)?'NETWORK_FETCH_FAILED':null;fail('PROVIDER_METADATA_UNAVAILABLE',{operation:operationOverride??(path==='key'?'key_metadata':path.startsWith('byok?')?'byok_configuration':'model_endpoints'),transportError:error?.name,transportReason});}
}
function prepare(request,model,allowPlain=false){
 if(request&&Object.hasOwn(request,'plainMessages')){
  const messages=request.plainMessages;
  if(!allowPlain||Object.keys(request).some(k=>!['plainMessages','maxOutputTokens'].includes(k)))fail('REQUEST_UNSUPPORTED');
  if(!integer(request.maxOutputTokens,1,2048)||!Array.isArray(messages)||!messages.length||messages.length>13||messages.length%2!==1||JSON.stringify(messages).length>24000||messages.some((m,i)=>!m||Object.keys(m).some(k=>!['role','content'].includes(k))||m.role!==(i%2===0?'user':'assistant')||typeof m.content!=='string'||!m.content.trim()))fail('REQUEST_INVALID');
  return JSON.parse(JSON.stringify({model,messages,max_tokens:request.maxOutputTokens,n:1,stream:false}));
 }

 if(!request||Object.keys(request).some(k=>!['instructions','input','maxOutputTokens','tools','toolChoice','toolMessages','imageInputs'].includes(k)))fail('REQUEST_UNSUPPORTED');
 const {instructions,input,maxOutputTokens,tools=[],toolChoice='auto',toolMessages=[],imageInputs=[]}=request;
 if(!Array.isArray(imageInputs)||imageInputs.length)fail('IMAGE_PRICING_UNVERIFIED');
 if(typeof instructions!=='string'||instructions.length>48000||typeof input!=='string'||input.length>24000||!integer(maxOutputTokens,1,2048))fail('REQUEST_INVALID');
 if(!Array.isArray(toolMessages)||toolMessages.length>12||!Array.isArray(tools)||tools.length>32||!['auto','none','required'].includes(toolChoice))fail('REQUEST_INVALID');
 if(toolMessages.some(m=>!m||!['assistant','tool'].includes(m.role)||Object.keys(m).some(k=>!['role','content','tool_calls','tool_call_id'].includes(k))||(m.content!=null&&typeof m.content!=='string')||(m.role==='tool'&&(typeof m.content!=='string'||typeof m.tool_call_id!=='string'))||(m.tool_calls!=null&&(!Array.isArray(m.tool_calls)||m.tool_calls.some(t=>t?.type!=='function'||typeof t.id!=='string'||typeof t.function?.name!=='string'||typeof t.function?.arguments!=='string'||Object.keys(t).some(k=>!['id','type','function'].includes(k))||Object.keys(t.function).some(k=>!['name','arguments'].includes(k)))))))fail('REQUEST_INVALID');
 if(tools.some(t=>t?.type!=='function'||typeof t.function?.name!=='string'||Object.keys(t).some(k=>!['type','function'].includes(k))||Object.keys(t.function).some(k=>!['name','description','parameters','strict'].includes(k))))fail('REQUEST_UNSUPPORTED');
 let serialized;try{serialized=JSON.stringify({tools,toolMessages});}catch{fail('REQUEST_INVALID');}
 if(serialized.length>24000||JSON.stringify(toolMessages).length>12000)fail('REQUEST_INVALID');
 // JSON clone prevents caller mutation during metadata reads. No plugins,
 // server tools, model routing aliases, cache hints or additional modalities.
 return JSON.parse(JSON.stringify({model,messages:[{role:'system',content:instructions},{role:'user',content:input},...toolMessages],max_tokens:maxOutputTokens,n:1,stream:false,...(tools.length?{tools,tool_choice:toolChoice}:{})}));
}
/** Throws a sanitized BudgetPreflightError; no caller boolean can authorize it.
 * reservedMicro is the caller's EXISTING atomic D1 reservation, not remaining
 * funds. maxCalls reserves a full-context bound for EACH potential tool round.
 * proposedBody is a cost plan only. paidCallAllowed requires the expiring owner-approved administrative record,
 * an exact key/origin/model and synthetic manager scope. Cost metadata alone
 * or any client-supplied flag never authorizes generation.
 */
export async function verifyProviderRequestBudget(env,request,{reservedMicro,maxCalls=1,fetcher=fetch}={}){
 if(!env?.OPENROUTER_API_KEY||typeof env.OPENROUTER_MODEL!=='string'||!/^\w[\w.-]*\/[\w.-]+$/.test(env.OPENROUTER_MODEL))fail('PROVIDER_CONFIGURATION_UNVERIFIED');
 if(!integer(reservedMicro,1,CEILING)||!integer(maxCalls,1,4))fail('LOCAL_RESERVATION_UNVERIFIED');
 // Invalid header characters must be distinguished without exposing any secret.
 if(typeof env.OPENROUTER_API_KEY!=='string'||/[^\x21-\x7e]/.test(env.OPENROUTER_API_KEY))fail('PROVIDER_CREDENTIAL_FORMAT_INVALID');
 const model=env.OPENROUTER_MODEL,body=prepare(request,model,env.AI_BASELINE_REQUEST===true);
 const key=(await read('key',env.OPENROUTER_API_KEY,fetcher))?.data;
 if(!key||key.limit_reset!==null||key.include_byok_in_limit!==true)fail('KEY_BUDGET_UNVERIFIED');
 const limit=money(key.limit,Math.ceil),remaining=money(key.limit_remaining,Math.floor),usage=money(key.usage,Math.ceil);
 if(limit<1||limit>CEILING||remaining<0||remaining>limit||usage>limit||remaining+usage>limit)fail('KEY_BUDGET_UNVERIFIED');
 if(remaining===0)fail('PROVIDER_BUDGET_EXHAUSTED');
 if(key.expires_at!=null&&(!Number.isFinite(Date.parse(key.expires_at))||Date.parse(key.expires_at)<=Date.now()+10000))fail('KEY_BUDGET_UNVERIFIED');
 // A BYOK key can create a separate upstream bill. A past byok_usage==0 or
 // include_byok_in_limit flag does NOT establish that no such route exists.
 if(typeof key.workspace_id!=='string'||!/^[-a-zA-Z0-9]{1,100}$/.test(key.workspace_id))fail('BYOK_CONFIGURATION_UNVERIFIED');
 if(env.AI_TEST_WINDOW_ID&&key.workspace_id!==testWindowRecord.workspaceId)fail('ADMINISTRATIVE_WORKSPACE_MISMATCH');
 // Administrative inventory uses a separate server-only read credential.
 // Never send that credential to inference, return it, or use it for writes.
 let inventoryKey=env.OPENROUTER_API_KEY;
 if(env.OPENROUTER_MANAGEMENT_READ_KEY!==undefined){
  const candidate=env.OPENROUTER_MANAGEMENT_READ_KEY;
  if(typeof candidate!=='string'||candidate.length<16||candidate.length>2048||/[^\x21-\x7e]/.test(candidate))fail('PROVIDER_MANAGEMENT_CREDENTIAL_UNVERIFIED');
  const management=(await read('key',candidate,fetcher,'management_identity'))?.data;
  if(management?.is_management_key!==true)fail('PROVIDER_MANAGEMENT_CREDENTIAL_UNVERIFIED');
  inventoryKey=candidate;
 }
 const byok=await read('byok?workspace_id='+encodeURIComponent(key.workspace_id)+'&limit=1',inventoryKey,fetcher);
 if(!Array.isArray(byok?.data)||byok.data.length||byok.total_count!==0)fail('BYOK_CONFIGURATION_UNVERIFIED');
 const data=(await read('models/'+model+'/endpoints',env.OPENROUTER_API_KEY,fetcher))?.data;
 if(data?.id!==model||!Array.isArray(data.endpoints)||!data.endpoints.length||data.endpoints.length>100||JSON.stringify(data.architecture?.output_modalities)!=='["text"]')fail('MODEL_METADATA_UNVERIFIED');
 let promptTokens=0,promptRate=0n,completionRate=0n;const tags=[];
 for(const endpoint of data.endpoints){
 // A missing separate prompt ceiling never permits guessing a smaller context.
 // The complete model context remains a conservative upper bound for input.
 const promptBound=endpoint.max_prompt_tokens===null?endpoint.context_length:endpoint.max_prompt_tokens;
 if(endpoint.model_id!==model||!integer(endpoint.context_length)||!integer(promptBound)||promptBound>endpoint.context_length||!integer(endpoint.max_completion_tokens)||endpoint.max_completion_tokens<body.max_tokens||!Array.isArray(endpoint.supported_parameters)||!endpoint.supported_parameters.some(p=>['max_tokens','max_completion_tokens'].includes(p))||typeof endpoint.tag!=='string'||!/^[-a-z0-9]+(?:\/[-a-z0-9]+)*$/.test(endpoint.tag))fail('MODEL_METADATA_UNVERIFIED');
 if(body.tools?.length&&!endpoint.supported_parameters.includes('tools'))fail('MODEL_METADATA_UNVERIFIED');
 const p=endpoint.pricing;
 if(!p||typeof p!=='object'||Array.isArray(p))fail('PRICING_UNVERIFIED');
 const pr=decimal(p.prompt),cr=decimal(p.completion);
 for(const [name,value] of Object.entries(p)){
  if(['prompt','completion'].includes(name))continue;
  // Cached reads replace input-token pricing; no cache write/control is sent.
  if(name==='input_cache_read'){if(decimal(value)>pr)fail('PRICING_UNVERIFIED');continue;}
  if(name==='discount'&&(value===0||value==='0'))continue;
  // Search is not requested: native tools are local functions only. Effective
  // plugin-policy proof below is still mandatory before any paid dispatch.
  if(name==='web_search'){decimal(value);continue;}
  if(decimal(value)!==0n)fail('PRICING_UNVERIFIED');
 }
 // Omitted request/image entries are not assumed free: the exact outgoing
 // provider.max_price explicitly prohibits nonzero per-request/image prices.
 // Request is text-only; images/files/cache writes/server tools are forbidden.

 promptRate=pr>promptRate?pr:promptRate;completionRate=cr>completionRate?cr:completionRate;
 promptTokens=Math.max(promptTokens,promptBound);tags.push(endpoint.tag);
 }
 const promptCap=priceCap(promptRate),completionCap=priceCap(completionRate);
 // The full endpoint prompt maximum includes hidden chat framing, instructions,
 // tool schemas and the ENTIRE transcript. No guessed tokenizer overhead.
 const numerator=BigInt(promptTokens)*decimal(String(promptCap))+BigInt(body.max_tokens)*decimal(String(completionCap));
 const one=(numerator+SCALE-1n)/SCALE;
 const worst=one*BigInt(maxCalls);
 if(worst>BigInt(remaining))fail('PROVIDER_WORST_CASE_EXCEEDS_BALANCE');
 if(worst>BigInt(reservedMicro))fail('WORST_CASE_EXCEEDS_BUDGET');
 body.provider={only:[...new Set(tags)],allow_fallbacks:false,require_parameters:true,data_collection:'deny',max_price:{prompt:promptCap,completion:completionCap,request:'0',image:'0'}};
 const approved=await testWindowAllowsProvider(env);
 if(approved)body.plugins=disabledTestPlugins.map(p=>({...p}));
 return {paidCallAllowed:approved,blockedReason:approved?null:'PLUGIN_SETTINGS_UNVERIFIED',testWindowExpiresAt:approved?testWindowRecord.expiresAt:null,proposedBody:body,worstCaseMicro:Number(worst),perCallWorstCaseMicro:Number(one),promptTokenBound:promptTokens,maxCalls,keyRemainingMicro:remaining,verifiedAt:Date.now(),boundMethod:'full_endpoint_prompt_limit',limitations:['Read-only metadata is not a provider-side funds reservation.','Recheck before every call; never automatically retry uncertain paid calls.','Images, BYOK, nonzero ancillary pricing and unverified metadata are blocked.','Full-context bounds may exceed small request reservations.',approved?'Temporary owner-approved administrative plugin observation; expiry and exact synthetic scope are enforced.':'No current scoped administrative plugin verification; generation remains blocked.']};
}
