import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {tokenHash} from '../src/sessions.mjs';
test('manager can find imported drafts and rejected products while employees only see verified catalog',async()=>{
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1),('e','employee',1); INSERT INTO products(id,name,review_status) VALUES('v','Search verified','verified'),('d','Search draft','draft'),('r','Search rejected','rejected');");
 const tokens={m:'a'.repeat(64),e:'b'.repeat(64)};for(const [id,token] of Object.entries(tokens))sqlite.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES(?,?,?)').run(await tokenHash(token),id,Date.now()+60000);
 const call=token=>worker.fetch(new Request('https://test/v1/products?q=Search',{headers:token?{Authorization:'Bearer '+token}:{}}),{DB});
 assert.equal((await call()).status,401);const manager=await (await call(tokens.m)).json(),employee=await (await call(tokens.e)).json();assert.deepEqual(new Set(manager.products.map(p=>p.id)),new Set(['v','d','r']));assert.deepEqual(employee.products.map(p=>p.id),['v']);assert.equal(manager.products.find(p=>p.id==='d').review_status,'draft');
});
