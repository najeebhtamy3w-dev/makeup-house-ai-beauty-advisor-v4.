import test from 'node:test';
import assert from 'node:assert/strict';
import {embedTexts} from '../src/embedding-provider.mjs';
const env={AI_EMBEDDINGS_ENABLED:'true',OPENROUTER_API_KEY:'test',OPENROUTER_EMBEDDING_MODEL:'test/model'};
const allow=async()=>true;
test('disabled provider never sends data',async()=>{await assert.rejects(embedTexts({...env,AI_EMBEDDINGS_ENABLED:'false'},['x'],{fetcher:()=>assert.fail()}),/disabled/);});
test('revoked authorization after reservation blocks network',async()=>{let n=0;await assert.rejects(embedTexts(env,['x'],{authorize:async()=>++n===1,reserve:allow,fetcher:()=>assert.fail()}),/denied/);});
test('provider vectors are restored to input order',async()=>{const result=await embedTexts(env,['a','b'],{authorize:allow,reserve:allow,fetcher:async(url,req)=>{assert.equal(JSON.parse(req.body).provider.data_collection,'deny');return Response.json({model:'test/model',data:[{index:1,embedding:[0,1]},{index:0,embedding:[1,0]}]});}});assert.deepEqual(result.vectors,[[1,0],[0,1]]);});
test('invalid dimensions rejected',async()=>{await assert.rejects(embedTexts(env,['a','b'],{authorize:allow,reserve:allow,fetcher:async()=>Response.json({model:'test/model',data:[{index:0,embedding:[1]},{index:1,embedding:[1,2]}]})}),/Invalid embedding/);});
