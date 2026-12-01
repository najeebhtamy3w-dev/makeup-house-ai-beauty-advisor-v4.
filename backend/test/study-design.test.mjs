import test from 'node:test';
import assert from 'node:assert/strict';
import {studyDesign} from '../src/research.mjs';
test('randomized trial is not automatically high quality',()=>assert.deepEqual(studyDesign({pubType:'Randomized Controlled Trial'}),{design:'randomized_trial',qualityStatus:'not_assessed',requiresMethodologyReview:true}));
test('systematic review recognized from structured metadata',()=>assert.equal(studyDesign({pubTypeList:{pubType:['Systematic Review']}}).design,'evidence_synthesis'));
test('generic review not treated as systematic',()=>assert.equal(studyDesign({pubType:'Review'}).design,'review_unspecified'));
test('missing metadata stays unknown',()=>assert.equal(studyDesign({}).design,'unknown'));
