import test from 'node:test';
import assert from 'node:assert/strict';
import {knowledgeEmbeddingKey,validCachedVector,readKnowledgeVector,storeKnowledgeVector} from '../src/embedding-cache.mjs';
const record={id:'p1',revision:1,model:'m',text:'verified knowledge'};
test('cache identity changes with model, revision or content',async()=>{const key=await knowledgeEmbeddingKey(record);for(const change of [{revision:2},{model:'other'},{text:'updated'},{id:'p2'}])assert.notEqual(await knowledgeEmbeddingKey({...record,...change}),key);});
test('malformed vectors rejected',()=>{for(const v of [[],[0],[NaN],[Infinity],['1']])assert.equal(validCachedVector(v),false);});
test('corrupt cached data ignored',async()=>{const db={prepare:()=>({bind:()=>({first:async()=>({vector_json:'bad'})})})};assert.equal(await readKnowledgeVector(db,record),null);});
test('invalid vectors never written',async()=>{await assert.rejects(storeKnowledgeVector({prepare:()=>assert.fail()},record,[0]),/Invalid vector/);});
