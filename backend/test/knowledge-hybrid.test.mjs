import test from 'node:test';
import assert from 'node:assert/strict';
import {retrieveHybridKnowledge} from '../src/knowledge-hybrid.mjs';
function database(){const rows=new Map();return {prepare:sql=>({bind:(key,model,value)=>({first:async()=>rows.get(key),run:async()=>{rows.set(key,{vector_json:value});}})})};}
const records=[{id:'a',revision:1,text:'hair',verified:true},{id:'b',revision:1,text:'nails',verified:true}];
test('hybrid retrieval reuses cached knowledge vectors',async()=>{const db=database();let calls=[];const embed=async texts=>{calls.push(texts);return {model:'m',vectors:texts.map(t=>t==='nails'?[0,1]:[1,0])};};const args={query:'scalp',records,model:'m',embed};assert.deepEqual(await retrieveHybridKnowledge(db,args),['a']);assert.deepEqual(await retrieveHybridKnowledge(db,args),['a']);assert.deepEqual(calls,[['scalp','hair','nails'],['scalp']]);});
test('unverified knowledge rejected before network',async()=>{await assert.rejects(retrieveHybridKnowledge(database(),{query:'x',records:[{...records[0],verified:false}],model:'m',embed:()=>assert.fail()}),/Unverified/);});
test('lexical results cannot escape authorized candidate scope',async()=>{assert.deepEqual(await retrieveHybridKnowledge(database(),{query:'x',records,model:'m',lexicalIds:['foreign','a'],embed:async()=>({model:'m',vectors:[[1,0],[1,0],[0,1]]})}),['a']);});
