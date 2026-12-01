import test from 'node:test';
import assert from 'node:assert/strict';
import {hybridRecall} from '../src/hybrid-recall.mjs';
const user=body=>({role:'user',body});
test('semantic recall finds a relevant turn without lexical overlap',async()=>{
 const turns=[user('تساقط الشعر'),user('لون الأظافر'),user('مرحبا')];
 const recalled=await hybridRecall('فقدان الخصل',turns,{recentCount:1,embed:async()=>({model:'m',vectors:[[1,0],[0,1],[1,0]]})});
 assert.deepEqual(recalled,[user('تساقط الشعر')]);
});
test('topic reset prevents embedding calls',async()=>{assert.deepEqual(await hybridRecall('موضوع جديد',[user('قديم')],{embed:()=>assert.fail()}),[]);});
test('without embedding provider preserves lexical recall',async()=>{assert.deepEqual(await hybridRecall('الشعر',[user('الشعر'),user('مرحبا')],{recentCount:1}),[user('الشعر')]);});
test('embedding errors propagate instead of concealing cost failures',async()=>{await assert.rejects(hybridRecall('سؤال',[user('قديم'),user('حديث')],{recentCount:1,embed:async()=>{throw Error('settlement');}}),/settlement/);});
