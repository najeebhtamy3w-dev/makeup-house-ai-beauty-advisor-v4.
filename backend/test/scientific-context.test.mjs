import test from 'node:test';
import assert from 'node:assert/strict';
import {scientificInstructions} from '../src/scientific.mjs';
test('explicit topic reset drops stale routing',()=>{const s=scientificInstructions('موضوع جديد: بشرتي دهنية',[{role:'user',body:'شعري يتساقط'}]);assert.match(s,/skin:/);assert.doesNotMatch(s,/hair:/);});
test('correction guidance is present',()=>{const s=scientificInstructions('لا، ليس مفاجئًا');assert.match(s,/latest explicit correction/);assert.match(s,/negated symptoms/);});
