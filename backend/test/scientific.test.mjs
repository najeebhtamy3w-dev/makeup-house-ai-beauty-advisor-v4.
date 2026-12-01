import test from 'node:test';
import assert from 'node:assert/strict';
import {scientificInstructions} from '../src/scientific.mjs';
test('Arabic follow-up retains hair specialization',()=>assert.match(scientificInstructions('مفاجئ',[{role:'user',body:'يتساقط شعري'}]),/hair:/));
test('multiple cosmetic specialties combine',()=>{const s=scientificInstructions('روتين البشرة مع ريتينول');assert.match(s,/skin:/);assert.match(s,/routine:/);assert.match(s,/ingredients:/);});
test('unknown subject retains domain and evidence constraints',()=>assert.match(scientificInstructions('hello'),/Never invent citations/));
