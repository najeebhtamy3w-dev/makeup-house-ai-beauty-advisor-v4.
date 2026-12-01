import test from 'node:test';
import assert from 'node:assert/strict';
import {handleSessions,tokenHash} from '../src/sessions.mjs';
const url=new URL('https://test/v1/staff/s1/sessions');
const manager={id:'m1',role:'manager'};
test('employee cannot issue session',async()=>assert.equal((await handleSessions(new Request(url,{method:'POST'}),{}, {id:'s1',role:'employee'},url)).status,403));
test('manager issues hashed session for active staff',async()=>{
 let args;
 const env={DB:{prepare(){return {bind(...a){args=a;return {run:async()=>({meta:{changes:1}})}}}}}};
 const r=await handleSessions(new Request(url,{method:'POST'}),env,manager,url);
 assert.equal(r.status,201);const body=await r.json();assert.equal(body.token.length,64);assert.equal(args[0],await tokenHash(body.token));assert.notEqual(args[0],body.token);assert.equal(args[2],'s1');
});
test('inactive staff cannot receive session',async()=>{
 const env={DB:{prepare(){return {bind(){return {run:async()=>({meta:{changes:0}})}}}}}};
 assert.equal((await handleSessions(new Request(url,{method:'POST'}),env,manager,url)).status,404);
});
test('self logout revokes hashed token',async()=>{
 const u=new URL('https://test/v1/session'),token='a'.repeat(64);let args;
 const env={DB:{prepare(){return {bind(...a){args=a;return {run:async()=>({})}}}}}};
 assert.equal((await handleSessions(new Request(u,{method:'DELETE',headers:{Authorization:'Bearer '+token}}),env,manager,u)).status,204);
 assert.deepEqual(args,[await tokenHash(token),'m1']);
});
