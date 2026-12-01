import test from 'node:test';
import assert from 'node:assert/strict';
import {scientificReviewContext,applyScientificReview} from '../src/advisor-orchestration.mjs';
test('no evidence is not proof',()=>assert.equal(scientificReviewContext({}).tasks.find(t=>t.specialty==='evidence').status,'insufficient'));
test('conflicting claims removed deterministically',()=>{const review=scientificReviewContext({conflicts:[{supports:['a'],opposes:['b']}]});const result=applyScientificReview({claims:[{evidenceIds:['a']},{evidenceIds:['c']}],limitations:[]},review);assert.deepEqual(result.claims,[{evidenceIds:['c']}]);assert.equal(result.limitations.length,1);});
test('unconflicted claims preserved',()=>{const x={claims:[{evidenceIds:['a']}],limitations:[]};assert.deepEqual(applyScientificReview(x,scientificReviewContext({})),x);});

test('conflict review preserves limitation bound and mandatory warning',()=>{const review=scientificReviewContext({conflicts:[{supports:['a'],opposes:['b']}]});const result=applyScientificReview({claims:[],limitations:Array.from({length:8},(_,i)=>'limit '+i)},review);assert.equal(result.limitations.length,8);assert.match(result.limitations[0],/متعارضة/);});
