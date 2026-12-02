import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handleConsultations} from '../src/consultations.mjs';
function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).sort())db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 db.exec("INSERT INTO staff VALUES('a','manager',1),('b','employee',1); INSERT INTO customers(id,name,phone,cloud_ai_consent) VALUES('customer','Name','777123456',1); INSERT INTO consultations(id,staff_id,customer_id) VALUES('own','a',NULL),('other','b',NULL),('private','a','customer'); INSERT INTO messages(id,consultation_id,role,body) VALUES('m1','own','user','مرحبا'),('m2','own','assistant','أهلا'),('secret','other','user','secret'),('personal','private','user','private');");
 const env={DB:{prepare(sql){const s=db.prepare(sql);return {bind(...args){return {first:async()=>s.get(...args),all:async()=>({results:s.all(...args)})};}}}}};
 const call=async(path,role='manager')=>{const url=new URL('https://test/v1/consultations'+path);return handleConsultations(new Request(url),env,{id:'a',role},url);};return {db,call};
}
test('history isolates staff and returns messages chronologically',async()=>{const {call}=fixture();const list=await (await call('')).json();assert.deepEqual(list.consultations.map(c=>c.id),['private','own']);assert.equal((await call('/other')).status,404);const detail=await (await call('/own')).json();assert.deepEqual(detail.messages.map(m=>m.id),['m1','m2']);});
test('withdrawn consent hides customer history, leaves general history available',async()=>{const {db,call}=fixture();db.exec("UPDATE customers SET cloud_ai_consent=0");assert.equal((await call('/private')).status,404);assert.deepEqual((await (await call('')).json()).consultations.map(c=>c.id),['own']);});
test('employee cannot read customer history even with matching owner',async()=>{const {call}=fixture();assert.equal((await call('/private','employee')).status,404);assert.equal((await call('/own','employee')).status,200);});
test('cursor validation and bounded pagination',async()=>{const {db,call}=fixture();assert.equal((await call('?before=-1')).status,400);assert.equal((await call('?before=1e3')).status,400);for(let i=0;i<32;i++)db.prepare("INSERT INTO consultations(id,staff_id) VALUES(?,'a')").run('page'+i);const first=await (await call('')).json();assert.equal(first.consultations.length,30);assert.ok(first.nextCursor);const second=await (await call('?before='+first.nextCursor)).json();assert.equal(second.consultations.length,4);assert.equal(second.nextCursor,null);assert.equal(new Set([...first.consultations,...second.consultations].map(c=>c.id)).size,34);});
