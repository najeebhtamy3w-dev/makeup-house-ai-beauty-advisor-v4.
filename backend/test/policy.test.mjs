import test from 'node:test';
import assert from 'node:assert/strict';
import {validateClassification,verifiedProducts,cosmeticProfile} from '../src/policy.mjs';
import {generate} from '../src/openai.mjs';
test('classification fails closed',()=>{assert.equal(validateClassification('sports'),false);assert.equal(validateClassification(undefined),false);assert.equal(validateClassification('cosmetic'),true)});
test('exclude unverified records',()=>assert.deepEqual(verifiedProducts([{id:'a',review_status:'draft'}]),[]));
test('exclude identity fields',()=>assert.deepEqual(cosmeticProfile({phone:'secret',name:'secret',skin_type:'dry'}),{skin_type:'dry'}));
test('missing API configuration fails',async()=>assert.rejects(generate({}, {maxOutputTokens:100})));
test('transport disables storage and returns usage',async()=>{const result=await generate({OPENAI_API_KEY:'fake',OPENAI_MODEL:'test'},{instructions:'test',input:'test',maxOutputTokens:100},async(url,opts)=>{assert.equal(JSON.parse(opts.body).store,false);return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:'ok'}]}],usage:{input_tokens:1}})}});assert.equal(result.text,'ok')});
