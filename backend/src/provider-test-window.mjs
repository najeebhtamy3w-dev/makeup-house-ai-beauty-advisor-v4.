// Owner V2.3: temporary administrative verification, never a permanent bypass.
// This committed, server-only record contains no credentials or customer data.
import {providerTestWindow} from './provider-test-window-record.mjs';
export const disabledTestPlugins=['web','file-parser','response-healing','pareto-router'].map(id=>({id,enabled:false}));
export async function sha256(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');}
export function testWindowCurrent(env,record=providerTestWindow,now=Date.now()){
 const observed=Date.parse(record.observedAt),expires=Date.parse(record.expiresAt);
 const scoped24=record.authority==='OWNER_V3.5'&&record.baselineOnly===true;
 return (record.authority==='OWNER_V2.3'||scoped24)&&record.enabled===true&&Number.isFinite(observed)&&Number.isFinite(expires)&&now>=observed&&now<expires&&expires-observed<=(scoped24?86400000:3600000)&&env.AI_TEST_WINDOW_ID===record.id&&env.AI_RUNTIME_ORIGIN===record.origin&&env.OPENROUTER_MODEL===record.model&&record.plugins?.length===4&&disabledTestPlugins.every(p=>record.plugins.some(x=>x.id===p.id&&x.preventOverrides===false&&(x.id==='web'||x.id==='file-parser'||x.enabled===false)));
}
export async function testWindowAllowsInput(env,staff,input,record=providerTestWindow){
 if(record.authority==='OWNER_V3.5'&&record.baselineOnly===true&&env.AI_BASELINE_REQUEST!==true)return false;
 const general=Array.isArray(record.generalStaffIds)&&record.generalStaffIds.includes(staff.id);
 if(!testWindowCurrent(env,record)||staff.role!=='manager'||(!general&&staff.id!==record.staffId)||!input||typeof input.question!=='string')return false;
 if(general&&input.customerId!=null)return false;
 if(input.customerId!=null&&!record.syntheticCustomerIds.includes(input.customerId))return false;
 if(input.productIds?.some(id=>!record.syntheticProductIds.includes(id))||input.visionProposalId!==undefined)return false;
 // A user cannot label arbitrary personal data as a test. Exact synthetic
 // prompts only; do not inherit an existing real consultation/customer.
 if(input.consultationId!==undefined&&!/^v23-[a-f0-9-]{36}$/.test(input.consultationId))return false;
 return general||record.questionHashes.includes(await sha256(input.question));
}
export async function testWindowAllowsProvider(env,record=providerTestWindow){
 return (record.authority!=='OWNER_V3.5'||record.baselineOnly!==true||env.AI_BASELINE_REQUEST===true)&&testWindowCurrent(env,record)&&env.AI_RUNTIME_TEST_SCOPE===true&&await sha256(env.OPENROUTER_API_KEY??'')===record.keyHash;
}
export const testWindowRecord=providerTestWindow;

// Fixed diagnostic codes only; never return raw provider/SQL/credential errors.
export function scopedTestFailureCode(error){
 const codes={'REQUEST_INVALID':'WIRE_TRANSCRIPT_INVALID','REQUEST_UNSUPPORTED':'WIRE_REQUEST_UNSUPPORTED','MODEL_METADATA_UNVERIFIED':'MODEL_METADATA_UNVERIFIED','WORST_CASE_EXCEEDS_BUDGET':'WORST_CASE_EXCEEDS_BUDGET','Incomplete router response':'MODEL_OUTPUT_INCOMPLETE','Unverified agent cost':'AGENT_COST_UNVERIFIED','Agent stage limit':'AGENT_STAGE_LIMIT','Tool not authorized':'TOOL_NOT_AUTHORIZED','Invalid tool arguments':'TOOL_ARGUMENTS_INVALID','Unsafe tool result':'TOOL_RESULT_UNSAFE','Invalid query':'TOOL_QUERY_INVALID','Agent authorization denied':'AUTHORIZATION_CHANGED','Critical tool context exceeds safe bound':'CRITICAL_CONTEXT_TOO_LARGE'};
 if(typeof error?.message==='string'&&/^D1_ERROR:/.test(error.message))return 'DATABASE_OPERATION_FAILED';
 return Object.hasOwn(codes,error?.message)?codes[error.message]:'INTERNAL_OPERATION_FAILED';
}
