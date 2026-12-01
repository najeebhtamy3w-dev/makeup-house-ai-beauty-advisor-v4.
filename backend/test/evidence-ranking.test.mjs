import test from 'node:test';
import assert from 'node:assert/strict';
import {rankScientificEvidence} from '../src/evidence-ranking.mjs';
test('semantic ranking preserves all opposing evidence and original records',async()=>{
 const db={prepare:()=>({bind:()=>({first:async()=>null,run:async()=>({})})})};
 const evidence=[{id:'a',revision:1,claim:'nails',comparison:{direction:'opposes'}},{id:'b',revision:1,claim:'hair',comparison:{direction:'supports'}}];
 const result=await rankScientificEvidence(db,'scalp',evidence,{model:'m',embed:async texts=>({model:'m',vectors:texts.map(t=>t==='nails'?[0,1]:[1,0])})});
 assert.deepEqual(result,[evidence[1],evidence[0]]);
});
