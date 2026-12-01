import test from 'node:test';import assert from 'node:assert/strict';import {handleProductImport} from '../src/product-import.mjs';
const url=new URL('https://example.org/v1/products/import'),p={name:'Test',barcode:'001234567890'};
const call=(body,env={},role='manager')=>handleProductImport(new Request(url,{method:'POST',body:JSON.stringify(body)}),env,{id:'m',role},url);
test('employee denied',async()=>assert.equal((await call({}, {},'employee')).status,403));
test('duplicate batch rejected before writes',async()=>assert.equal((await call({products:[p,p],dryRun:false})).status,400));
test('financial fields rejected',async()=>assert.equal((await call({products:[{...p,cost:1}],dryRun:true})).status,400));
test('dry run preserves leading zeros and does not write',async()=>{const env={DB:{prepare(){return {bind(b){assert.equal(b,p.barcode);return {first:async()=>null}}}}}};assert.deepEqual(await (await call({products:[p],dryRun:true},env)).json(),{valid:1,imported:0});});
