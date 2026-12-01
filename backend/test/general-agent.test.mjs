import test from 'node:test';
import assert from 'node:assert/strict';
import {executeSemanticTool,semanticTools} from '../src/semantic-tools.mjs';
const call=query=>({function:{name:'search_general_knowledge',arguments:JSON.stringify({query})}});
test('global knowledge agent exposes functional reviewed retrieval',async()=>{
 assert.ok(semanticTools.some(t=>t.function.name==='search_general_knowledge'));
 const db={prepare(sql){assert.match(sql,/review_status='verified'/);return {bind:()=>({all:async()=>({results:[{id:'a',inci_name:'Glycerin',source_url:'https://example.org',facts_json:'{"role":"humectant"}'}]})})}}};
 const result=await executeSemanticTool(db,call('glycerin'));assert.equal(result.records[0].scope,'ingredient_background_only');assert.match(result.limitation,/not product-specific/);
});
test('global knowledge agent rejects invalid arguments',async()=>{await assert.rejects(()=>executeSemanticTool(null,call('x')),/Invalid query/);});
