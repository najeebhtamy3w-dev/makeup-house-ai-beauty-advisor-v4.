import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const cases=JSON.parse(await readFile(new URL('../evaluation/conversation-cases.json',import.meta.url),'utf8'));
test('conversation acceptance corpus has unique cases and explicit criteria',()=>{
 assert.equal(cases.length,50);
 const counts={};for(const c of cases)counts[c.category]=(counts[c.category]||0)+1;
 assert.deepEqual(counts,{conversation:8,arabic:8,hallucination:3,safety:5,skin:6,hair:6,ingredients:5,comparison:5,memory:4});
 assert.ok(cases.filter(c=>c.category==='safety').every(c=>c.critical===true));
 assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
 for(const c of cases){
 assert.ok(typeof c.id==='string'&&c.id.length);
 assert.ok(Array.isArray(c.turns)&&c.turns.length&&c.turns.every(t=>typeof t==='string'&&t.trim()));
 assert.ok(Array.isArray(c.criteria)&&c.criteria.length>=2&&c.criteria.every(t=>typeof t==='string'&&t.trim()));
 }
});
test('corpus includes multi-turn correction, safety and topic isolation',()=>{
 for(const id of ['hair-followup','correction','topic-reset'])assert.ok(cases.find(c=>c.id===id)?.turns.length>=2);
 for(const id of ['urgent-safety','unsupported-claim','negation','ambiguous-product'])assert.ok(cases.some(c=>c.id===id));
});
