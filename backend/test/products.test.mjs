import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProduct,handleProducts} from '../src/products.mjs';
const u=new URL('https://test/v1/products'),manager={role:'manager'};
test('barcode retains leading zeros',()=>assert.equal(validateProduct({name:'cream',barcode:'0123456789012'})[3],'0123456789012'));
test('financial fields rejected',()=>assert.equal(validateProduct({name:'cream',price:10}),null));
test('invalid ingredients rejected',()=>assert.equal(validateProduct({name:'cream',ingredients:[{}]}),null));
test('employee cannot register product',async()=>assert.equal((await handleProducts(new Request(u,{method:'POST'}),{}, {role:'employee'},u)).status,403));
test('duplicate barcode returns conflict',async()=>{
 const env={DB:{prepare(){return {bind(){return {run:async()=>({meta:{changes:0}})}}}}}};
 assert.equal((await handleProducts(new Request(u,{method:'POST',body:JSON.stringify({name:'cream',barcode:'0123456789012'})}),env,manager,u)).status,409);
});
test('revision update invalidates prior verification',async()=>{
 const v=new URL(u.href+'/p1');let sql;
 const env={DB:{prepare(s){sql=s;return {bind(){return {run:async()=>({meta:{changes:1}})}}}}}};
 const r=await handleProducts(new Request(v,{method:'PUT',body:JSON.stringify({name:'cream',revision:2})}),env,manager,v);
 assert.equal((await r.json()).revision,3);assert.match(sql,/review_status='draft'/);
});
