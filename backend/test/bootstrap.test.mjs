import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import worker from '../src/worker.mjs';
import {tokenHash} from '../src/sessions.mjs';
function fixture(){
 const {sqlite:db,DB}=sqliteFixture({migrations:['0001_initial.sql','0003_sessions.sql']});
 return {db,env:{DB,BOOTSTRAP_TOKEN:'b'.repeat(64)}};
}
const request=(token='b'.repeat(64))=>new Request('https://test/v1/auth/bootstrap',{method:'POST',headers:{Authorization:'Bearer '+token}});
test('bootstrap disabled without runtime secret',async()=>{assert.equal((await worker.fetch(request(),{})).status,503);});
test('bootstrap rejects incorrect secret without creating staff',async()=>{const {db,env}=fixture();assert.equal((await worker.fetch(request('c'.repeat(64)),env)).status,401);assert.equal(db.prepare('SELECT count(*) AS n FROM staff').get().n,0);});
test('bootstrap creates one manager, stores only session hash, authenticates and revokes',async()=>{
 const {db,env}=fixture();const res=await worker.fetch(request(),env);assert.equal(res.status,201);const body=await res.json();assert.match(body.token,/^[a-f0-9]{64}$/);assert.ok(body.expiresAt>Date.now());
 const row=db.prepare('SELECT * FROM sessions').get();assert.equal(row.token_hash,await tokenHash(body.token));assert.notEqual(row.token_hash,body.token);
 const headers={Authorization:'Bearer '+body.token};
 assert.equal((await worker.fetch(new Request('https://test/v1/session',{headers}),env)).status,200);
 assert.equal((await worker.fetch(request(),env)).status,409);
 assert.equal(db.prepare('SELECT count(*) AS n FROM staff').get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events').get().n,1);
 assert.equal((await worker.fetch(new Request('https://test/v1/session',{method:'DELETE',headers}),env)).status,204);
 assert.equal((await worker.fetch(new Request('https://test/v1/session',{headers}),env)).status,401);
});
test('existing inactive manager permanently blocks bootstrap',async()=>{
 const {db,env}=fixture();db.exec("INSERT INTO staff VALUES('owner','manager',0)");assert.equal((await worker.fetch(request(),env)).status,409);assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n,0);
});
test('bootstrap batch failure rolls back manager creation',async()=>{
 const {db,env}=fixture();db.exec("CREATE TRIGGER fail_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await worker.fetch(request(),env)).status,500);assert.equal(db.prepare('SELECT count(*) AS n FROM staff').get().n,0);
});
