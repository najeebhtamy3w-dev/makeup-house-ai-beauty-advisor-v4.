import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStaff} from '../src/staff.mjs';
const u=new URL('https://test/v1/staff'),manager={id:'m1',role:'manager'};
test('employee denied staff administration',async()=>assert.equal((await handleStaff(new Request(u),{}, {role:'employee'},u)).status,403));
test('manager creates employee only',async()=>{
 let statements;
 const env={DB:{prepare(sql){return {bind(...args){return {sql,args}}}},batch:async s=>{statements=s;return []}}};
 const r=await handleStaff(new Request(u,{method:'POST'}),env,manager,u);
 assert.equal(r.status,201);assert.equal((await r.json()).role,'employee');assert.match(statements[0].sql,/'employee'/);
});
test('manager account cannot be deactivated by employee deletion route',async()=>{
 const target=new URL(u.href+'/m1');let statements;
 const env={DB:{prepare(sql){return {bind(...args){return {sql,args}}}},batch:async s=>{statements=s;return [{meta:{changes:0}},{meta:{changes:0}}]}}};
 assert.equal((await handleStaff(new Request(target,{method:'DELETE'}),env,manager,target)).status,404);
 assert.match(statements[0].sql,/role='employee'/);
});
