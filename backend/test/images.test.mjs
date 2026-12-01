import test from 'node:test';
import assert from 'node:assert/strict';
import {handleImages} from '../src/images.mjs';
const url=new URL('https://test/v1/products/p1/images');
const manager={role:'manager'};
const env={IMAGES:{},DB:{prepare(){return {bind(){return {first:async()=>({id:'p1'})}}}}}};
test('unrelated route ignored',async()=>assert.equal(await handleImages(new Request('https://test/health'),{},manager,new URL('https://test/health')),null));
test('missing R2 fails closed',async()=>assert.equal((await handleImages(new Request(url),{},manager,url)).status,503));
test('employee upload denied',async()=>assert.equal((await handleImages(new Request(url,{method:'POST'}),env,{role:'employee'},url)).status,403));
test('invalid image rejected',async()=>assert.equal((await handleImages(new Request(url,{method:'POST',headers:{'Content-Type':'image/png'},body:'not an image'}),env,manager,url)).status,415));
test('oversize upload rejected',async()=>assert.equal((await handleImages(new Request(url,{method:'POST',headers:{'Content-Length':'5242881'}}),env,manager,url)).status,413));
test('valid image upload persists reference',async()=>{
 let saved,record;
 const e={IMAGES:{put:async(k,b,m)=>{saved={k,b,m}}},DB:{prepare(sql){return {bind(...args){return {first:async()=>sql.includes('content_hash')?null:({id:'p1'}),run:async()=>{record=args;return {meta:{changes:1}}}}}}}}};
 const response=await handleImages(new Request(url,{method:'POST',headers:{'Content-Type':'image/png'},body:new Uint8Array([137,80,78,71,13,10,26,10])}),e,manager,url);
 assert.equal(response.status,201);assert.equal(record[1],'p1');assert.equal(record[2],saved.k);
});

test('duplicate image returns existing id without upload',async()=>{
 const e={IMAGES:{put:async()=>{throw Error('unexpected upload')}},DB:{prepare(sql){return {bind(){return {first:async()=>sql.includes('content_hash')?{id:'existing',deletion_pending:0}:{id:'p1'}}}}}}};
 const r=await handleImages(new Request(url,{method:'POST',headers:{'Content-Type':'image/png'},body:new Uint8Array([137,80,78,71,13,10,26,10])}),e,manager,url);
 assert.equal(r.status,200);assert.equal((await r.json()).id,'existing');
});
test('employee cannot delete image',async()=>{
 const u=new URL(url.href+'/i1');
 assert.equal((await handleImages(new Request(u,{method:'DELETE'}),env,{role:'employee'},u)).status,403);
});
test('manager deletion marks pending before removing object and reference',async()=>{
 const u=new URL(url.href+'/i1'),steps=[];
 const e={IMAGES:{delete:async()=>steps.push('object')},DB:{prepare(sql){return {bind(){return {first:async()=>({object_key:'key'}),run:async()=>steps.push(sql.startsWith('UPDATE')?'pending':'reference')}}}}}};
 assert.equal((await handleImages(new Request(u,{method:'DELETE'}),e,manager,u)).status,204);
 assert.deepEqual(steps,['pending','object','reference']);
});
