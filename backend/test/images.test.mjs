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
 const e={IMAGES:{put:async(k,b,m)=>{saved={k,b,m}}},DB:{prepare(sql){return {bind(...args){return {first:async()=>({id:'p1'}),run:async()=>{record=args;return {meta:{changes:1}}}}}}}}};
 const response=await handleImages(new Request(url,{method:'POST',headers:{'Content-Type':'image/png'},body:new Uint8Array([137,80,78,71,13,10,26,10])}),e,manager,url);
 assert.equal(response.status,201);assert.equal(record[1],'p1');assert.equal(record[2],saved.k);
});
