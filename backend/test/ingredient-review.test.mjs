import test from 'node:test';
import assert from 'node:assert/strict';
import {handleIngredientAdmin} from '../src/ingredient-admin.mjs';
const call=(path,method,body,role='manager',env={})=>handleIngredientAdmin(new Request('https://example.org'+path,{method,body:JSON.stringify(body)}),env,{id:'m',role},new URL('https://example.org'+path));
test('employee cannot approve ingredient',async()=>assert.equal((await call('/v1/ingredients/a','PATCH',{status:'verified'},'employee')).status,403));
test('self interaction rejected',async()=>assert.equal((await call('/v1/ingredient-interactions','POST',{a:'a',b:'a',precaution:'x',sourceUrl:'https://example.org'})).status,400));
test('interaction review requires verified ingredient identities',async()=>{let sql;const env={DB:{prepare(s){if(!sql)sql=s;return {bind(){return {}}}},batch:async()=>[{meta:{changes:0}},{meta:{changes:0}}]}};assert.equal((await call('/v1/ingredient-interactions/a','PATCH',{status:'verified'},'manager',env)).status,409);assert.match(sql,/review_status='verified'/);});
