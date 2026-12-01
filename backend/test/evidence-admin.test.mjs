import test from 'node:test';
import assert from 'node:assert/strict';
import {handleEvidence} from '../src/evidence-admin.mjs';
const u=new URL('https://test/v1/products/p1/evidence'),manager={id:'m1',role:'manager'};
const req=(url,method,data)=>new Request(url,{method,body:JSON.stringify(data)});
test('employee cannot review evidence',async()=>assert.equal((await handleEvidence(new Request(u),{}, {role:'employee'},u)).status,403));
test('invalid source rejected',async()=>assert.equal((await handleEvidence(req(u,'POST',{claim:'test',type:'label',sourceUrl:'http://example.org'}),{},manager,u)).status,400));
test('new evidence is draft and linked to current revision',async()=>{
 let sql;const env={DB:{prepare(s){sql=s;return {bind(){return {run:async()=>({meta:{changes:1}})}}}}}};
 const r=await handleEvidence(req(u,'POST',{claim:'test',type:'label',sourceUrl:'https://example.org'}),env,manager,u);
 assert.equal(r.status,201);assert.equal((await r.json()).status,'draft');assert.match(sql,/SELECT \?,id,revision/);
});
test('review transition denied if no eligible record',async()=>{
 const v=new URL(u.href+'/e1');const env={DB:{prepare(){return {bind(){return {}}}},batch:async()=>[{meta:{changes:0}},{meta:{changes:0}}]}};
 assert.equal((await handleEvidence(req(v,'PATCH',{status:'verified'}),env,manager,v)).status,409);
});
