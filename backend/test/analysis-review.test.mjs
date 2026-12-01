import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAnalysis,handleAnalysisReview} from '../src/analysis-review.mjs';
const a={summary:'Summary',claims:[{text:'Claim',evidenceIds:['e1']}],limitations:[]};
test('known evidence accepted',()=>assert.equal(validateAnalysis(a,[{id:'e1'}]),true));
test('invented evidence rejected',()=>assert.equal(validateAnalysis(a,[]),false));
test('uncited claim rejected',()=>assert.equal(validateAnalysis({...a,claims:[{text:'Claim',evidenceIds:[]}]},[]),false));
test('employee cannot approve analysis',async()=>{const u=new URL('https://test/v1/products/p1/analysis');assert.equal((await handleAnalysisReview(new Request(u),{}, {role:'employee'},u)).status,403);});
