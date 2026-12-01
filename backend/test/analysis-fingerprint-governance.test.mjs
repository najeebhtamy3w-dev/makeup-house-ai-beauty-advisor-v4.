import test from 'node:test';import assert from 'node:assert/strict';import {evidenceFingerprint} from '../src/analysis-cache.mjs';
const p={id:'p',revision:1,ingredients_json:'[]'},e={id:'e',productId:'p',revision:1,source:'https://example.org',claim:'claim',type:'peer_reviewed'};
test('methodology changes invalidate cache',async()=>assert.notEqual(await evidenceFingerprint(p,[{...e,methodologyStatus:'low_concern'}]),await evidenceFingerprint(p,[{...e,methodologyStatus:'some_concern'}])));
test('comparison direction changes invalidate cache',async()=>assert.notEqual(await evidenceFingerprint(p,[{...e,comparison:{direction:'supports'}}]),await evidenceFingerprint(p,[{...e,comparison:{direction:'opposes'}}])));
test('source scope changes invalidate cache',async()=>assert.notEqual(await evidenceFingerprint(p,[{...e,scope:'a'}]),await evidenceFingerprint(p,[{...e,scope:'b'}])));
