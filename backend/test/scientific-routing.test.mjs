import test from 'node:test';
import assert from 'node:assert/strict';
import {scientificInstructions} from '../src/scientific.mjs';
test('routes Arabic formulation',()=>assert.match(scientificInstructions('ما تركيبة المستحلب؟'),/formulation:/));
test('routes safety and skin together',()=>{const s=scientificInstructions('وجهي فيه تورم');assert.match(s,/safety:/);assert.match(s,/skin:/);});
test('retains hair context in short followup',()=>assert.match(scientificInstructions('مفاجئ',[{role:'user',body:'شعري يتساقط'}]),/hair:/));
