import test from 'node:test';
import assert from 'node:assert/strict';
import {scientificReviewContext,applyScientificReview} from '../src/advisor-orchestration.mjs';
test('no evidence is not proof',()=>assert.equal(scientificReviewContext({}).tasks.find(t=>t.specialty==='evidence').status,'insufficient'));
test('conflicting claims removed deterministically',()=>{const review=scientificReviewContext({conflicts:[{supports:['a'],opposes:['b']}]});const result=applyScientificReview({claims:[{evidenceIds:['a']},{evidenceIds:['c']}],limitations:[]},review);assert.deepEqual(result.claims,[{evidenceIds:['c']}]);assert.equal(result.limitations.length,1);});
test('unconflicted claims preserved',()=>{const x={claims:[{evidenceIds:['a']}],limitations:[]};assert.deepEqual(applyScientificReview(x,scientificReviewContext({})),x);});

test('conflict review preserves limitation bound and mandatory warning',()=>{const review=scientificReviewContext({conflicts:[{supports:['a'],opposes:['b']}]});const result=applyScientificReview({claims:[],limitations:Array.from({length:8},(_,i)=>'limit '+i)},review);assert.equal(result.limitations.length,8);assert.match(result.limitations[0],/متعارضة/);});

test('ingredient review distinguishes partial, matched and unknown coverage',()=>{
 const status=coverageDetails=>scientificReviewContext({ingredients:{coverageDetails}}).tasks.find(t=>t.specialty==='ingredient_coverage').status;
 assert.equal(status({requested:5,matched:2,incompleteLists:0}),'partial');
 assert.equal(status({requested:2,matched:2,incompleteLists:1}),'partial');
 assert.equal(status({requested:2,matched:2,incompleteLists:0}),'listed_names_matched');
 assert.equal(status({requested:0,matched:0,incompleteLists:0}),'unknown');
 assert.equal(status(undefined),'unknown');
});

test('partial ingredient disclosure cannot be omitted by model',()=>{const review=scientificReviewContext({ingredients:{coverageDetails:{requested:3,matched:1,incompleteLists:0}}});const result=applyScientificReview({claims:[],limitations:[]},review);assert.match(result.limitations[0],/جزئية/);});

test('truncated interaction retrieval forces disclosure even with empty model limitations',()=>{const review=scientificReviewContext({ingredients:{compatibility:{truncated:true}}});assert.equal(review.tasks.find(t=>t.specialty==='interaction_coverage').status,'partial');assert.match(applyScientificReview({claims:[],limitations:[]},review).limitations[0],/محدودة/);});
