import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {migratePreviewAuthentication,PREVIEW_AUTH_TARGET as target} from '../scripts/preview-auth-migrate.mjs';
const migration=await readFile(new URL('../migrations/0097_authentication.sql',import.meta.url),'utf8');
const token='synthetic-token-never-print';
const commit='a'.repeat(40);
const env={CI:'true',WORKERS_CI:'1',WORKERS_CI_BRANCH:target.branch,WORKERS_CI_COMMIT_SHA:commit,CLOUDFLARE_ACCOUNT_ID:target.accountId,CLOUDFLARE_API_TOKEN:token};
const gitContext=()=>({head:commit,branch:target.branch});
function fixture(options={}){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE staff(id TEXT PRIMARY KEY,role TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1); CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,staff_id TEXT NOT NULL REFERENCES staff(id),expires_at INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0); INSERT INTO staff VALUES('preserved','manager',1); INSERT INTO sessions VALUES('existing-hash','preserved',100,0);");
 if(options.history){sqlite.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');sqlite.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run('0001_initial.sql');}
 const calls=[],checkpoints=[];let writes=0;
 const fetcher=async(url,request)=>{
  assert.equal(request.headers.Authorization,'Bearer '+token);assert.equal(request.redirect,'error');
  assert.ok(!url.includes(target.productionDatabaseId));calls.push({url,method:request.method});
  const base='https://api.cloudflare.com/client/v4/accounts/'+target.accountId;
  if(options.permissionDenied)return Response.json({success:false,errors:[{message:token}]},{status:403});
  if(url===base)return Response.json({success:true,result:{id:options.accountId??target.accountId}});
  if(url===base+'/d1/database/'+target.databaseId)return Response.json({success:true,result:{uuid:options.databaseId??target.databaseId,name:options.databaseName??target.databaseName}});
  if(url.endsWith('/time_travel/bookmark'))return Response.json({success:true,result:options.noBookmark?{}:{bookmark:'00000001-00000002-checkpoint'}});
  assert.equal(url,base+'/d1/database/'+target.databaseId+'/query');
  const {batch}=JSON.parse(request.body);assert.ok(Array.isArray(batch));
  const mutate=batch.some(statement=>/^\s*(CREATE|INSERT|ALTER)/i.test(statement.sql));
  if(mutate){writes++;if(options.beforeWrite)options.beforeWrite(sqlite);}
  const results=[];
  try{
   if(mutate)sqlite.exec('BEGIN');
   for(const {sql,params=[]} of batch){
    if(/^\s*(SELECT|PRAGMA)/i.test(sql))results.push({success:true,results:sqlite.prepare(sql).all(...params)});
    else{sqlite.prepare(sql).run(...params);results.push({success:true,results:[]});}
   }
   if(mutate)sqlite.exec('COMMIT');
  }catch{
   if(mutate)sqlite.exec('ROLLBACK');return Response.json({success:false,errors:[{message:'Synthetic error containing '+token}]});
  }
  if(mutate&&options.uncertainAfterCommit)throw Error('Synthetic timeout '+token);
  return Response.json({success:true,result:results});
 };
 const deps={env:{...env},gitContext,fetcher,loadMigration:async()=>migration,loadMigrationNames:async()=>['0001_initial.sql',target.migration],saveCheckpoint:async checkpoint=>{checkpoints.push(checkpoint);return !options.checkpointSaveFailure;},now:()=>new Date('2026-12-02T00:00:00Z')};
 return {sqlite,calls,checkpoints,deps,get writes(){return writes;}};
}
test('default absent build context performs no requests or writes and reports sanitized BLOCKED',async()=>{
 let calls=0;const report=await migratePreviewAuthentication({env:{},fetcher:async()=>{calls++;throw Error(token);}});assert.equal(report.status,'BLOCKED');assert.equal(report.reason,'WORKERS_BUILD_CONTEXT_UNAVAILABLE');assert.equal(calls,0);assert.equal(report.writeAttempted,false);assert.ok(!JSON.stringify(report).includes(token));
});
test('non-target and production branches never request Cloudflare',async()=>{
 for(const branch of ['main','production','integration/other','']){const f=fixture();f.deps.env.WORKERS_CI_BRANCH=branch;const result=await migratePreviewAuthentication(f.deps);assert.notEqual(result.status,'PASS');assert.equal(f.calls.length,0);assert.equal(f.writes,0);}
});
test('missing credentials, account mismatch and unverified source provenance fail before any network request',async()=>{
 for(const change of [e=>delete e.CLOUDFLARE_API_TOKEN,e=>e.CLOUDFLARE_ACCOUNT_ID='b'.repeat(32),e=>e.WORKERS_CI_COMMIT_SHA='wrong']){const f=fixture();change(f.deps.env);assert.equal((await migratePreviewAuthentication(f.deps)).status,'BLOCKED');assert.equal(f.calls.length,0);}
 for(const git of [{head:'b'.repeat(40),branch:target.branch},{head:commit,branch:'main'},{head:commit,branch:null,branchHead:'b'.repeat(40)}]){const f=fixture();f.deps.gitContext=()=>git;assert.equal((await migratePreviewAuthentication(f.deps)).reason,'BUILD_PROVENANCE_MISMATCH');assert.equal(f.calls.length,0);}
});
test('token scope failures and wrong account/database identity never mutate or expose provider data',async()=>{
 for(const options of [{permissionDenied:true},{accountId:'wrong'},{databaseId:target.productionDatabaseId},{databaseName:'mh-beauty-v4-db'}]){const f=fixture(options);const result=await migratePreviewAuthentication(f.deps);assert.equal(result.status,'BLOCKED');assert.equal(f.writes,0);assert.ok(!JSON.stringify(result).includes(token));assert.ok(f.calls.every(c=>!c.url.includes(target.productionDatabaseId)));}
});
test('modified migration or arbitrary injected SQL is rejected before network access',async()=>{
 const f=fixture();f.deps.loadMigration=async()=>migration+'\nDROP TABLE staff;';const report=await migratePreviewAuthentication(f.deps);assert.equal(report.reason,'MIGRATION_CHECKSUM_MISMATCH');assert.equal(f.calls.length,0);assert.equal(f.writes,0);
});
test('time travel checkpoint and durable save are required before mutation',async()=>{
 for(const options of [{noBookmark:true},{checkpointSaveFailure:true}]){const f=fixture(options);const report=await migratePreviewAuthentication(f.deps);assert.equal(report.status,'BLOCKED');assert.equal(f.writes,0);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name LIKE 'auth_%'").get().n,0);}
});
test('exact Preview migration commits once, preserves data and does not fabricate conventional migration history',async()=>{
 const f=fixture();const report=await migratePreviewAuthentication(f.deps);assert.equal(report.status,'PASS');assert.equal(report.reason,'APPLIED_AND_VERIFIED');assert.equal(f.writes,1);assert.equal(f.checkpoints.length,1);assert.equal(f.checkpoints[0].databaseId,target.databaseId);
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM staff').get().n,1);assert.equal(f.sqlite.prepare('SELECT token_hash FROM sessions').get().token_hash,'existing-hash');assert.ok(f.sqlite.prepare('PRAGMA table_info(sessions)').all().some(c=>c.name==='started_at'));
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='d1_migrations'").get().n,0);
 const ledger=f.sqlite.prepare('SELECT * FROM mh_preview_schema_migrations').get();assert.equal(ledger.name,target.migration);assert.equal(ledger.sha256,target.migrationSha256);assert.equal(ledger.checkpoint,'00000001-00000002-checkpoint');
 const again=await migratePreviewAuthentication(f.deps);assert.equal(again.reason,'ALREADY_APPLIED');assert.equal(f.writes,1);assert.equal(f.checkpoints.length,1);
});
test('existing conventional history is inspected and preserved, not re-applied',async()=>{
 const f=fixture({history:true});assert.equal((await migratePreviewAuthentication(f.deps)).status,'PASS');assert.deepEqual(f.sqlite.prepare('SELECT name FROM d1_migrations').all().map(r=>r.name),['0001_initial.sql']);
});
test('an independently applied migration is accepted only with complete matching schema and existing tracked history',async()=>{
 const f=fixture({history:true});f.sqlite.exec(migration);f.sqlite.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(target.migration);const result=await migratePreviewAuthentication(f.deps);assert.equal(result.reason,'ALREADY_APPLIED');assert.equal(f.writes,0);assert.equal(f.checkpoints.length,0);
});
test('partial, untracked, modified and inconsistent auth schemas block instead of guessing',async()=>{
 for(const setup of [db=>db.exec('CREATE TABLE auth_setup_claim(x TEXT)'),db=>db.exec('ALTER TABLE sessions ADD COLUMN started_at INTEGER'),db=>db.exec(migration),db=>{db.exec(migration);db.exec('ALTER TABLE auth_credentials ADD COLUMN extra TEXT');},db=>{db.exec('CREATE TABLE d1_migrations(name TEXT)');db.prepare('INSERT INTO d1_migrations VALUES(?)').run(target.migration);}]){
  const f=fixture();setup(f.sqlite);const report=await migratePreviewAuthentication(f.deps);assert.equal(report.status,'BLOCKED');assert.equal(f.writes,0);
 }
});
test('unknown or duplicate historical migration names require human review',async()=>{
 const f=fixture({history:true});f.sqlite.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run('external_unknown.sql');assert.equal((await migratePreviewAuthentication(f.deps)).reason,'MIGRATION_HISTORY_REQUIRES_REVIEW');assert.equal(f.writes,0);
});
test('failed DDL batch rolls back the dedicated ledger and does not retry the write',async()=>{
 const f=fixture({beforeWrite(db){db.exec('CREATE TABLE auth_credentials(unexpected TEXT)');}});const report=await migratePreviewAuthentication(f.deps);assert.equal(report.status,'BLOCKED');assert.equal(f.writes,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='mh_preview_schema_migrations'").get().n,0);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='auth_rate_limits'").get().n,0);
});
test('a committed write with a lost response is verified without repeating any DDL',async()=>{
 const f=fixture({uncertainAfterCommit:true});const report=await migratePreviewAuthentication(f.deps);assert.equal(report.status,'PASS');assert.equal(report.reason,'VERIFIED_AFTER_UNCERTAIN_WRITE');assert.equal(f.writes,1);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM mh_preview_schema_migrations').get().n,1);
});
test('detached CI checkout must match the exact target branch ref and build commit',async()=>{
 const f=fixture();f.deps.gitContext=()=>({head:commit,branch:null,branchHead:commit});assert.equal((await migratePreviewAuthentication(f.deps)).status,'PASS');
});
