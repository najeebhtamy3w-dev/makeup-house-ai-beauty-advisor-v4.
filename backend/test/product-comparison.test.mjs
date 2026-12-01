import test from 'node:test';
import assert from 'node:assert/strict';
import {compareVerifiedProducts} from '../src/product-comparison.mjs';
test('comparison preserves selected identity and excludes unrelated fields',()=>{const p=[{id:'a',name:'A',cost:9},{id:'b',name:'B'}];const r=compareVerifiedProducts(p,['a','b']);assert.equal(r.products.length,2);assert.equal(r.products[0].cost,undefined);});
test('comparison rejects unselected and duplicate products',()=>{assert.throws(()=>compareVerifiedProducts([{id:'a'}],['a','b']),/not selected/);assert.throws(()=>compareVerifiedProducts([],['a','a']),/Invalid/);});
