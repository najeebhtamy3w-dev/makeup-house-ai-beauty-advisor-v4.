import test from 'node:test';
import assert from 'node:assert/strict';
import {recallRelevantTurns} from '../src/conversation-recall.mjs';
const u=body=>({role:'user',body});
const a=body=>({role:'assistant',body});
test('recalls relevant older user turns only and normalizes Arabic',()=>{
 const h=[u('أعاني من جفاف البشرة'),a('جفاف البشرة'),u('الشعر طويل'),u('مرحبا')];
 assert.deepEqual(recallRelevantTurns('جفاف البشرَة',h,{recentCount:1}),[u('أعاني من جفاف البشرة')]);
});
test('does not cross explicit topic reset',()=>{
 const h=[u('جفاف البشرة'),u('موضوع جديد'),u('مرحبا')];
 assert.deepEqual(recallRelevantTurns('جفاف البشرة',h,{recentCount:1}),[]);
 assert.deepEqual(recallRelevantTurns('موضوع جديد جفاف البشرة',h),[]);
});
test('redacts contact and excludes recent turns',()=>{
 const h=[u('جفاف البشرة 777123456'),u('جفاف البشرة الآن')];
 assert.deepEqual(recallRelevantTurns('جفاف البشرة',h,{recentCount:1}),[u('جفاف البشرة [number removed]')]);
});
