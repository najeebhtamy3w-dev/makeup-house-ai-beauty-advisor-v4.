// Owner V2.3: temporary administrative verification, never a permanent bypass.
// This committed, server-only record contains no credentials or customer data.
import {providerTestWindow} from './provider-test-window-record.mjs';
export const disabledTestPlugins=['web','file-parser','response-healing','pareto-router'].map(id=>({id,enabled:false}));
export async function sha256(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');}
export function testWindowCurrent(env,record=providerTestWindow,now=Date.now()){
 const observed=Date.parse(record.observedAt),expires=Date.parse(record.expiresAt);
 return record.authority==='OWNER_V2.3'&&record.enabled===true&&Number.isFinite(observed)&&Number.isFinite(expires)&&now>=observed&&now<expires&&expires-observed<=3600000&&env.AI_TEST_WINDOW_ID===record.id&&env.AI_RUNTIME_ORIGIN===record.origin&&env.OPENROUTER_MODEL===record.model&&record.plugins?.length===4&&disabledTestPlugins.every(p=>record.plugins.some(x=>x.id===p.id&&x.preventOverrides===false&&(x.id==='web'||x.id==='file-parser'||x.enabled===false)));
}
export async function testWindowAllowsInput(env,staff,input,record=providerTestWindow){
 if(!testWindowCurrent(env,record)||staff.role!=='manager'||staff.id!==record.staffId||!input||typeof input.question!=='string')return false;
 if(input.customerId!=null&&!record.syntheticCustomerIds.includes(input.customerId))return false;
 if(input.productIds?.some(id=>!record.syntheticProductIds.includes(id))||input.visionProposalId!==undefined)return false;
 // A user cannot label arbitrary personal data as a test. Exact synthetic
 // prompts only; do not inherit an existing real consultation/customer.
 if(input.consultationId!==undefined&&!/^v23-[a-f0-9-]{36}$/.test(input.consultationId))return false;
 return record.questionHashes.includes(await sha256(input.question));
}
export async function testWindowAllowsProvider(env,record=providerTestWindow){
 return testWindowCurrent(env,record)&&env.AI_RUNTIME_TEST_SCOPE===true&&await sha256(env.OPENROUTER_API_KEY??'')===record.keyHash;
}
export const testWindowRecord=providerTestWindow;
