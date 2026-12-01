import test from 'node:test';
import assert from 'node:assert/strict';
import {readResearchJSON} from '../src/research-response.mjs';
test('valid JSON',async()=>assert.deepEqual(await readResearchJSON(Response.json({ok:true})),{ok:true}));
test('oversized streamed body rejected',async()=>assert.rejects(readResearchJSON(new Response('123456'),5),/too large/));
test('oversized declared body rejected',async()=>assert.rejects(readResearchJSON(new Response('{}',{headers:{'content-length':'100'}}),5),/too large/));
test('invalid JSON rejected',async()=>assert.rejects(readResearchJSON(new Response('not json'))));
