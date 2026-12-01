import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationFlags} from '../src/research.mjs';
test('retracted publication quarantined',()=>assert.equal(publicationFlags({pubTypeList:{pubType:['Retracted Publication']}}).reviewStatus,'quarantined'));
test('expression of concern quarantined',()=>assert.equal(publicationFlags({pubType:'Expression of Concern'}).retractionStatus,'flagged'));
test('ordinary publication not cleared without verification',()=>assert.equal(publicationFlags({pubType:'Journal Article'}).retractionStatus,'not_checked'));
