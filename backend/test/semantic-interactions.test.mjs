import test from 'node:test';
import assert from 'node:assert/strict';
import {executeSemanticTool} from '../src/semantic-tools.mjs';
const call=names=>({function:{name:'check_ingredient_interactions',arguments:JSON.stringify({names})}});
const db={prepare(sql){return {bind(...args){return {
 async first(){const id={niacinamide:'a',retinol:'b'}[args[0]];return id?{id,inci_name:args[0],source_url:'https://example.org/review',facts_json:'{}'}:null;},
 async all(){assert.match(sql,/review_status='verified'/);assert.deepEqual(args,['a','b','a','b']);return {results:[{ingredient_a:'a',ingredient_b:'b',precaution:'Synthetic precaution',source_url:'https://example.org/review'}]};}
 };}};}};
test('interaction tool resolves verified identities and returns precautions',async()=>{
 const result=await executeSemanticTool(db,call(['Niacinamide','Retinol']));
 assert.equal(result.status,'precautions_found');assert.equal(result.matched,2);assert.equal(result.precautions.length,1);
});
test('unknown ingredient prevents a compatibility conclusion',async()=>{
 const result=await executeSemanticTool(db,call(['Retinol','Unknown']));
 assert.equal(result.status,'insufficient_identity');assert.equal(result.matched,1);
});
test('invalid or private names are rejected before database access',async()=>{
 for(const names of [['Retinol'],['Retinol','777123456'],['a','b','c','d','e','f']])await assert.rejects(executeSemanticTool(null,call(names)),/Invalid ingredient names/);
});
