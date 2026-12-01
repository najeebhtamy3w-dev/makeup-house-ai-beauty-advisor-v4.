import test from 'node:test';
import assert from 'node:assert/strict';
import {scientificInstructions,normalizeArabicForRouting,activeConversation,isTopicReset} from '../src/scientific.mjs';
test('Arabic follow-up retains hair specialization',()=>assert.match(scientificInstructions('مفاجئ',[{role:'user',body:'يتساقط شعري'}]),/hair:/));
test('multiple cosmetic specialties combine',()=>{const s=scientificInstructions('روتين البشرة مع ريتينول');assert.match(s,/skin:/);assert.match(s,/routine:/);assert.match(s,/ingredients:/);});
test('unknown subject retains domain and evidence constraints',()=>assert.match(scientificInstructions('hello'),/Never invent citations/));

test('Yemeni topic switch persists through subsequent short follow-up',()=>{
 const history=[{role:'user',body:'يتساقط شعري'},{role:'user',body:'نشتي نتكلم عن البشرة'},{role:'assistant',body:'هل بشرتك دهنية؟'}];
 const s=scientificInstructions('أيوه',history);assert.match(s,/skin:/);assert.doesNotMatch(s,/hair:/);
});
test('explicit topic change with inline subject drops stale specialty',()=>{
 const s=scientificInstructions('موضوع جديد: روتين البشرة',[{role:'user',body:'قشرة الشعر'}]);assert.match(s,/skin:/);assert.match(s,/routine:/);assert.doesNotMatch(s,/hair:/);
});
test('Yemeni negation and natural Arabic guidance retained',()=>assert.match(scientificInstructions('مش دهني'),/Yemeni expressions/));

test('Arabic diacritics and elongation do not break specialty routing',()=>{assert.match(scientificInstructions('شَـعْري يتساقط'),/hair:/);assert.equal(normalizeArabicForRouting('إِيــش'),'ايش');});

test('normalized Yemeni reset isolates prior conversation',()=>{const history=[{role:'user',body:'تساقط الشعر'}];assert.equal(isTopicReset('أَشتي نتكلم عن البشرة'),true);assert.deepEqual(activeConversation('أَشتي نتكلم عن البشرة',history),{history:[],reset:true});assert.doesNotMatch(scientificInstructions('أَشتي نتكلم عن البشرة',history),/hair:/);});
