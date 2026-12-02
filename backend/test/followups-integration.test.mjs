import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {tokenHash} from '../src/sessions.mjs';
import worker from '../src/worker.mjs';
async function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1);INSERT INTO customers(id,name,phone,contact_consent,cosmetic_profile_json) VALUES('c','Synthetic','+967712345678',1,'{}');INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','Synthetic Product','verified','[\"Glycerin\"]');");const token='f'.repeat(64);sqlite.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES(?,?,?)').run(await tokenHash(token),'m',Date.now()+60000);
 const call=(path,method='GET',body)=>worker.fetch(new Request('https://test'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),{DB});return {call};
}
test('worker routes authenticated routine creation and retrieval through migrated database',async()=>{
 const {call}=await fixture();const plan={title:'مسودة بشرية',period:'morning',steps:[{productId:'p',productRevision:1,instructions:'تعليمات تحتاج مراجعة',frequency:'تكرار يحتاج مراجعة'}],notes:'',expectedRevision:0};
 assert.equal((await call('/v1/customers/c/routines/r','PUT',plan)).status,201);const result=await call('/v1/customers/c/routines/r');assert.equal(result.status,200);const body=await result.json();assert.equal(body.routine.status,'draft');assert.equal(body.validation.scientificVerified,false);assert.equal(body.validation.productIdentities[0].name,'Synthetic Product');
});
test('worker routes manual outbox and does not treat approval or opening as sending',async()=>{
 const {call}=await fixture();assert.equal((await call('/v1/outbox/m','PUT',{customerId:'c',body:'متابعة تجميلية',dueAt:null})).status,201);assert.equal((await call('/v1/outbox/m','POST',{action:'approve'})).status,200);const result=await (await call('/v1/outbox/m','POST',{action:'open'})).json();assert.equal(result.status,'opened');assert.equal(result.manualSendRequired,true);assert.ok(result.link.startsWith('https://wa.me/967712345678?text='));const list=await (await call('/v1/outbox')).json();assert.equal(list.messages[0].status,'opened');
});
