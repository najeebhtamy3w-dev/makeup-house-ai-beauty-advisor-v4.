import test from 'node:test';import assert from 'node:assert/strict';import {validateCustomer,handleCustomers} from '../src/customers.mjs';
const valid={name:'Test',phone:'+967123456789',contactConsent:false,profile:{skin_type:'dry'}};
test('consent is explicit and false preserved',()=>{assert.equal(validateCustomer(valid).consent,0);assert.equal(validateCustomer({...valid,contactConsent:undefined}),null);});
test('unexpected personal fields rejected',()=>assert.equal(validateCustomer({...valid,profile:{medical_history:'x'}}),null));
test('financial fields rejected',()=>assert.equal(validateCustomer({...valid,cost:1}),null));
test('employee cannot access customer contacts',async()=>{const url=new URL('https://example.org/v1/customers/a');assert.equal((await handleCustomers(new Request(url),{}, {role:'employee'},url)).status,403);});

const consentUrl=new URL('https://example.org/v1/customers/a/cloud-ai-consent');
const consentReq=body=>new Request(consentUrl,{method:'PUT',body:JSON.stringify(body)});
test('cloud consent endpoint rejects employees and ambiguous decisions',async()=>{
 assert.equal((await handleCustomers(consentReq({granted:true}),{},{role:'employee'},consentUrl)).status,403);
 for(const body of [{},{granted:1},{granted:true,contactConsent:true},null])assert.equal((await handleCustomers(consentReq(body),{},{role:'manager'},consentUrl)).status,400);
});
test('cloud consent grant and revoke are independent of contact consent and audited',async()=>{
 let writes;const db={prepare(sql){return {bind(...args){return {sql,args}}}},batch:async rows=>{writes=rows;return rows.map(()=>({meta:{changes:1}}))}};
 for(const granted of [true,false]){
 const res=await handleCustomers(consentReq({granted}),{DB:db},{id:'s1',role:'manager'},consentUrl);
 assert.equal(res.status,200);assert.equal((await res.json()).cloudAiConsent,granted);
 assert.equal(writes[0].args[0],Number(granted));assert.doesNotMatch(writes[0].sql,/contact_consent/);
 assert.equal(writes[1].args[2],granted?'cloud_ai_consent_granted':'cloud_ai_consent_revoked');
 }
});
