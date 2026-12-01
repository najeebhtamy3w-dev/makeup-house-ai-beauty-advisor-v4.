import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCompatibility} from '../src/ingredient-compatibility.mjs';
const records=[{id:'a'},{id:'b'}];
const valid={ingredient_a:'a',ingredient_b:'b',precaution:'Use caution',source_url:'https://example.org'};
const db=results=>({prepare(){return {bind(){return {all:async()=>({results})}}}}});
test('reject unrelated and malformed interaction records',async()=>{
 const result=await checkCompatibility(db([valid,{...valid,ingredient_b:'c'},{...valid,ingredient_b:'a'},{...valid,precaution:''}]),records);
 assert.deepEqual(result.precautions,[valid]);
});
test('report incomplete interaction retrieval',async()=>{
 const result=await checkCompatibility(db(Array(101).fill(valid)),records);
 assert.equal(result.truncated,true);assert.equal(result.precautions.length,100);
});
