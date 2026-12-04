import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir} from 'node:fs/promises';
import {migratePreviewFeatures,PREVIEW_FEATURE_MIGRATIONS as migrations} from '../scripts/preview-feature-migrate.mjs';
import {PREVIEW_AUTH_TARGET as target} from '../scripts/preview-auth-migrate.mjs';
const sources=new Map(await Promise.all(migrations.map(async spec=>[spec.name,await readFile(new URL('../migrations/'+spec.name,import.meta.url),'utf8')])));
const names=await readdir(new URL('../migrations/',import.meta.url));
const commit='b'.repeat(40),token='synthetic-feature-token-never-print';
const env={CI:'true',WORKERS_CI:'1',WORKERS_CI_BRANCH:target.branch,WORKERS_CI_COMMIT_SHA:commit,CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_ACCOUNT_ID:target.accountId};
const ledgerSql="CREATE TABLE mh_preview_schema_migrations(name TEXT PRIMARY KEY,sha256 TEXT NOT NULL,checkpoint TEXT NOT NULL,commit_sha TEXT NOT NULL,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)";
function fixture(options={}){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE staff(id TEXT PRIMARY KEY,role TEXT NOT NULL,active INTEGER NOT NULL);
 CREATE TABLE products(id TEXT PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE customers(id TEXT PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE consultations(id TEXT PRIMARY KEY);
 CREATE TABLE product_images(id TEXT PRIMARY KEY);
 CREATE TABLE ai_requests(id TEXT PRIMARY KEY);
 CREATE TABLE product_evidence(id TEXT PRIMARY KEY);
 CREATE TABLE ingredient_knowledge(id TEXT PRIMARY KEY);
 CREATE TABLE ingredient_interactions(id TEXT PRIMARY KEY);
 CREATE TABLE product_analysis(product_id TEXT PRIMARY KEY);
 CREATE TABLE routines(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customers(id),staff_id TEXT NOT NULL REFERENCES staff(id),plan_json TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 INSERT INTO staff VALUES('m','manager',1);INSERT INTO products VALUES('p','Product');INSERT INTO customers VALUES('c','Customer');INSERT INTO ai_requests VALUES('a');
 INSERT INTO routines VALUES('r','c','m','{"old":"preserved"}','draft','2026-01-01 12:00:00');`);
 const calls=[],checkpoints=[],writes=[];
 const fetcher=async(url,request)=>{
  assert.equal(request.headers.Authorization,'Bearer '+token);assert.equal(request.redirect,'error');assert.ok(!url.includes(target.productionDatabaseId));calls.push({url,method:request.method});
  const base='https://api.cloudflare.com/client/v4/accounts/'+target.accountId;
  if(options.permissionDenied)return Response.json({success:false,errors:[{message:token}]},{status:403});
  if(url===base)return Response.json({success:true,result:{id:options.accountId??target.accountId}});
  if(url===base+'/d1/database/'+target.databaseId)return Response.json({success:true,result:{uuid:options.databaseId??target.databaseId,name:options.databaseName??target.databaseName}});
  if(url.endsWith('/time_travel/bookmark'))return Response.json({success:true,result:options.noBookmark?{}:{bookmark:'00000001-00000002-feature-checkpoint'}});
  assert.equal(url,base+'/d1/database/'+target.databaseId+'/query');const {batch}=JSON.parse(request.body);
  const mutating=batch.some(s=>/^\s*(CREATE|INSERT|ALTER|UPDATE)/.test(s.sql));let migration;
  if(mutating){migration=batch[1].params[0];writes.push(migration);if(options.beforeWrite)options.beforeWrite(sqlite,migration);}
  const result=[];try{
   if(mutating)sqlite.exec('BEGIN');
   for(const {sql,params=[]} of batch){if(/^\s*(SELECT|PRAGMA)/.test(sql))result.push({success:true,results:sqlite.prepare(sql).all(...params)});else{sqlite.prepare(sql).run(...params);result.push({success:true,results:[]});}}
   if(mutating)sqlite.exec('COMMIT');
  }catch{if(mutating)sqlite.exec('ROLLBACK');return Response.json({success:false,errors:[{message:'Synthetic '+token}]});}
  if(mutating&&options.uncertain===migration)throw Error('Dropped response '+token);
  return Response.json({success:true,result});
 };
 const deps={env:{...env},fetcher,gitContext:()=>({head:commit,branch:target.branch}),loadMigration:async name=>sources.get(name),loadMigrationNames:async()=>names,saveCheckpoint:async checkpoint=>{checkpoints.push(checkpoint);return options.checkpointFail!==checkpoint.migration;},now:()=>new Date('2026-12-02T00:00:00Z')};
 return {sqlite,calls,writes,checkpoints,deps};
}
function resultFor(report,name){return report.migrations.find(item=>item.migration===name);}
test('no build context, non-target branch, missing token and bad provenance perform no network calls',async()=>{
 for(const setup of [deps=>deps.env={},deps=>deps.env.WORKERS_CI_BRANCH='main',deps=>delete deps.env.CLOUDFLARE_API_TOKEN,deps=>deps.env.CLOUDFLARE_ACCOUNT_ID='bad',deps=>deps.gitContext=()=>({head:commit,branch:'main'})]){const f=fixture();setup(f.deps);const report=await migratePreviewFeatures(f.deps);assert.notEqual(report.status,'PASS');assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);assert.ok(!JSON.stringify(report).includes(token));}
});
test('wrong identity or insufficient token scope cannot reach any migration write',async()=>{
 for(const options of [{accountId:'bad'},{databaseId:target.productionDatabaseId},{databaseName:'production'},{permissionDenied:true}]){const f=fixture(options);const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'BLOCKED');assert.equal(f.writes.length,0);assert.ok(!JSON.stringify(report).includes(token));}
});
test('all seven pinned migrations apply independently, preserve legacy rows and replay without DDL',async()=>{
 const f=fixture();const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PASS');assert.equal(f.writes.length,7);assert.equal(f.checkpoints.length,7);assert.ok(report.migrations.every(item=>item.reason==='APPLIED_AND_VERIFIED'));
 const routine=f.sqlite.prepare('SELECT * FROM routines').get();assert.equal(routine.plan_json,'{"old":"preserved"}');assert.equal(routine.origin,'legacy_unverified');assert.equal(routine.revision,1);assert.equal(routine.updated_at,'2026-01-01 12:00:00');assert.equal(routine.created_at,'2026-01-01 12:00:00');
 for(const table of ['staff','products','customers','ai_requests','routines'])assert.equal(f.sqlite.prepare('SELECT count(*) n FROM '+table).get().n,1);
 assert.deepEqual(f.sqlite.prepare('SELECT name,sha256 FROM mh_preview_schema_migrations ORDER BY name').all().map(row=>({...row})),migrations.map(spec=>({name:spec.name,sha256:spec.sha256})));
 const replay=await migratePreviewFeatures(f.deps);assert.equal(replay.status,'PASS');assert.ok(replay.migrations.every(item=>item.reason==='ALREADY_APPLIED'));assert.equal(f.writes.length,7);assert.equal(f.checkpoints.length,7);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='d1_migrations'").get().n,0);
});
test('existing authentication ledger is preserved and used without changing its contract',async()=>{
 const f=fixture();f.sqlite.exec(ledgerSql);f.sqlite.prepare('INSERT INTO mh_preview_schema_migrations(name,sha256,checkpoint,commit_sha) VALUES(?,?,?,?)').run(target.migration,target.migrationSha256,'auth-checkpoint',commit);assert.equal((await migratePreviewFeatures(f.deps)).status,'PASS');assert.equal(f.sqlite.prepare('SELECT sha256,checkpoint FROM mh_preview_schema_migrations WHERE name=?').get(target.migration).checkpoint,'auth-checkpoint');assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM mh_preview_schema_migrations').get().n,8);
});
test('partial legacy routine migration blocks only itself while independent features continue',async()=>{
 const f=fixture();f.sqlite.exec('ALTER TABLE routines ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PARTIAL');assert.equal(resultFor(report,'0093_routine_drafts.sql').reason,'PARTIAL_FEATURE_SCHEMA_REQUIRES_REVIEW');assert.equal(f.writes.length,6);assert.ok(!f.writes.includes('0093_routine_drafts.sql'));assert.equal(f.sqlite.prepare('SELECT plan_json FROM routines').get().plan_json,'{"old":"preserved"}');assert.equal(resultFor(report,'0096_customer_memory.sql').status,'PASS');
});
test('complete but untracked feature schemas are never adopted or overwritten',async()=>{
 const f=fixture();f.sqlite.exec(sources.get('0092_inventory_batches.sql'));const report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0092_inventory_batches.sql').reason,'UNTRACKED_FEATURE_SCHEMA_REQUIRES_REVIEW');assert.equal(f.writes.length,6);assert.equal(report.status,'PARTIAL');
});
test('tracked exact schemas are accepted without replaying, while divergent schemas stay blocked',async()=>{
 const f=fixture();f.sqlite.exec('CREATE TABLE d1_migrations(name TEXT NOT NULL UNIQUE)');f.sqlite.exec(sources.get('0095_vision_proposals.sql'));f.sqlite.prepare('INSERT INTO d1_migrations VALUES(?)').run('0095_vision_proposals.sql');let report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0095_vision_proposals.sql').reason,'ALREADY_APPLIED');assert.equal(f.writes.length,6);
 f.sqlite.exec('ALTER TABLE vision_proposals ADD COLUMN unexpected TEXT');report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0095_vision_proposals.sql').reason,'FEATURE_SCHEMA_MISMATCH');assert.equal(f.writes.length,6);
});
test('missing base dependencies affect only dependent migrations',async()=>{
 const f=fixture();f.sqlite.exec('DROP TABLE ai_requests');const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PARTIAL');assert.equal(resultFor(report,'0095_vision_proposals.sql').reason,'DEPENDENCY_SCHEMA_MISSING');assert.equal(resultFor(report,'0098_ai_routines.sql').reason,'DEPENDENCY_SCHEMA_MISSING');assert.equal(f.writes.length,4);
});
test('no bookmark or inability to save checkpoint prevents the affected write',async()=>{
 const no=fixture({noBookmark:true});let report=await migratePreviewFeatures(no.deps);assert.equal(report.status,'BLOCKED');assert.equal(no.writes.length,0);
 const f=fixture({checkpointFail:'0093_routine_drafts.sql'});report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0093_routine_drafts.sql').reason,'RECOVERY_CHECKPOINT_NOT_SAVED');assert.equal(f.writes.length,6);assert.ok(!f.writes.includes('0093_routine_drafts.sql'));
});
test('tampered migration never reaches SQL while other pinned independent migrations can proceed',async()=>{
 const f=fixture();f.deps.loadMigration=async name=>sources.get(name)+(name==='0092_inventory_batches.sql'?'\nDROP TABLE staff;':'');const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PARTIAL');assert.equal(resultFor(report,'0092_inventory_batches.sql').reason,'MIGRATION_CHECKSUM_MISMATCH');assert.equal(f.writes.length,6);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM staff').get().n,1);
});
test('unknown historical migration records block without inventing or erasing history',async()=>{
 const f=fixture();f.sqlite.exec("CREATE TABLE d1_migrations(name TEXT);INSERT INTO d1_migrations VALUES('external.sql')");const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'BLOCKED');assert.equal(f.writes.length,0);assert.equal(f.sqlite.prepare('SELECT name FROM d1_migrations').get().name,'external.sql');
});
test('atomic failure leaves migration ledger and legacy routine metadata unchanged',async()=>{
 const f=fixture({beforeWrite(db,name){if(name==='0093_routine_drafts.sql')db.exec('CREATE INDEX routines_customer_staff ON routines(customer_id,staff_id)');}});const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PARTIAL');assert.equal(resultFor(report,'0093_routine_drafts.sql').status,'BLOCKED');assert.equal(f.sqlite.prepare('PRAGMA table_info(routines)').all().some(c=>c.name==='origin'),false);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM mh_preview_schema_migrations WHERE name=?').get('0093_routine_drafts.sql').n,0);assert.equal(f.sqlite.prepare('SELECT plan_json FROM routines').get().plan_json,'{"old":"preserved"}');
});
test('lost response after commit is verified once and never re-executes DDL',async()=>{
 const f=fixture({uncertain:'0093_routine_drafts.sql'});const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PASS');assert.equal(resultFor(report,'0093_routine_drafts.sql').reason,'VERIFIED_AFTER_UNCERTAIN_WRITE');assert.equal(f.writes.filter(name=>name==='0093_routine_drafts.sql').length,1);
});
test('routine added columns with altered defaults or missing CHECK constraints fail closed',async()=>{
 const f=fixture();const altered=sources.get('0093_routine_drafts.sql').replace("CHECK(typeof(revision)='integer' AND revision>0)",'');f.sqlite.exec(altered);f.sqlite.exec('CREATE TABLE d1_migrations(name TEXT)');f.sqlite.prepare('INSERT INTO d1_migrations VALUES(?)').run('0093_routine_drafts.sql');const report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0093_routine_drafts.sql').reason,'FEATURE_SCHEMA_MISMATCH');assert.ok(!f.writes.includes('0093_routine_drafts.sql'));
});

test('unknown legacy routine triggers cannot turn the metadata backfill into hidden data mutations',async()=>{
 const f=fixture();f.sqlite.exec("CREATE TRIGGER alter_plan_after_update AFTER UPDATE ON routines BEGIN UPDATE routines SET plan_json='tampered' WHERE id=NEW.id; END");const report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0093_routine_drafts.sql').reason,'FEATURE_TRIGGERS_REQUIRE_REVIEW');assert.ok(!f.writes.includes('0093_routine_drafts.sql'));assert.equal(f.sqlite.prepare('SELECT plan_json FROM routines').get().plan_json,'{"old":"preserved"}');assert.equal(report.status,'PARTIAL');
});

test('AI routine proposal migration is explicitly pinned and enforces identity/request/status constraints',async()=>{
 assert.deepEqual(migrations.map(spec=>spec.name),['0092_inventory_batches.sql','0093_routine_drafts.sql','0095_vision_proposals.sql','0096_customer_memory.sql','0098_ai_routines.sql','0100_scientific_epoch.sql','0101_vision_consultation_scope.sql']);
 const f=fixture();assert.equal((await migratePreviewFeatures(f.deps)).status,'PASS');
 const insert=f.sqlite.prepare("INSERT INTO ai_routine_proposals(id,customer_id,staff_id,ai_request_id,request_json,context_hash,status) VALUES(?,?,?,?,?,?,?)");
 insert.run('proposal','c','m','a','{}','hash','needs_review');
 assert.throws(()=>insert.run('duplicate','c','m','a','{}','hash','needs_review'));
 assert.throws(()=>insert.run('wrong_customer','absent','m','unknown','{}','hash','processing'));
 f.sqlite.prepare('INSERT INTO ai_requests(id) VALUES(?)').run('second');
 assert.throws(()=>insert.run('wrong_status','c','m','second','{}','hash','approved'));
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_routine_proposals').get().n,1);
});
test('partial AI routine schema is blocked without blocking the other six independent migrations',async()=>{
 const f=fixture();f.sqlite.exec('CREATE TABLE ai_routine_proposals(id TEXT PRIMARY KEY)');const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PARTIAL');assert.equal(resultFor(report,'0098_ai_routines.sql').reason,'PARTIAL_FEATURE_SCHEMA_REQUIRES_REVIEW');assert.ok(!f.writes.includes('0098_ai_routines.sql'));assert.equal(f.writes.length,6);assert.equal(report.migrations.filter(item=>item.status==='PASS').length,6);
});

test('scientific epoch migration validates all fifteen triggers and accepts later positive revisions',async()=>{const f=fixture();let report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0100_scientific_epoch.sql').reason,'APPLIED_AND_VERIFIED');assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='trigger' AND name LIKE 'scientific_epoch_%'").get().n,15);f.sqlite.exec("UPDATE products SET name='Changed' WHERE id='p'");assert.equal(f.sqlite.prepare('SELECT revision FROM knowledge_epochs').get().revision,2);report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0100_scientific_epoch.sql').reason,'ALREADY_APPLIED');assert.equal(f.writes.length,7);});
test('missing epoch singleton or divergent scientific trigger is blocked without replay',async()=>{for(const mode of ['missing','trigger']){const f=fixture();assert.equal((await migratePreviewFeatures(f.deps)).status,'PASS');if(mode==='missing')f.sqlite.exec('DELETE FROM knowledge_epochs');else f.sqlite.exec("DROP TRIGGER scientific_epoch_products_update;CREATE TRIGGER scientific_epoch_products_update AFTER UPDATE ON products BEGIN UPDATE knowledge_epochs SET revision=revision+2 WHERE singleton=1; END");const report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0100_scientific_epoch.sql').reason,mode==='missing'?'SCIENTIFIC_EPOCH_STATE_INVALID':'FEATURE_SCHEMA_MISMATCH');assert.equal(f.writes.length,7);}});
test('unknown scientific dependency trigger blocks only epoch migration',async()=>{const f=fixture();f.sqlite.exec("CREATE TRIGGER unknown_science_trigger AFTER UPDATE ON products BEGIN UPDATE products SET name='unexpected' WHERE id=NEW.id; END");const report=await migratePreviewFeatures(f.deps);assert.equal(report.status,'PARTIAL');assert.equal(resultFor(report,'0100_scientific_epoch.sql').reason,'FEATURE_TRIGGERS_REQUIRE_REVIEW');assert.ok(!f.writes.includes('0100_scientific_epoch.sql'));assert.equal(f.writes.length,6);assert.equal(f.sqlite.prepare("SELECT name FROM products WHERE id='p'").get().name,'Product');});
test('partial scientific epoch schema is not adopted or reset',async()=>{const f=fixture();f.sqlite.exec("CREATE TABLE knowledge_epochs(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>0));INSERT INTO knowledge_epochs VALUES(1,9)");const report=await migratePreviewFeatures(f.deps);assert.equal(resultFor(report,'0100_scientific_epoch.sql').reason,'PARTIAL_FEATURE_SCHEMA_REQUIRES_REVIEW');assert.ok(!f.writes.includes('0100_scientific_epoch.sql'));assert.equal(f.sqlite.prepare('SELECT revision FROM knowledge_epochs').get().revision,9);});

test('vision scope upgrades old proposals and retains scoped image tombstones on erasure',async()=>{
 const f=fixture();
 f.sqlite.exec(sources.get('0095_vision_proposals.sql'));
 f.sqlite.exec(`CREATE TABLE d1_migrations(name TEXT);
 INSERT INTO d1_migrations VALUES('0095_vision_proposals.sql');
 INSERT INTO consultations VALUES('session');
 INSERT INTO product_images VALUES('image');
 INSERT INTO vision_proposals(id,product_id,product_revision,staff_id,ai_request_id,images_json,status)
 VALUES('old','p',1,'m','a','[]','confirmed');`);
 const report=await migratePreviewFeatures(f.deps);
 assert.equal(resultFor(report,'0101_vision_consultation_scope.sql')?.reason,'APPLIED_AND_VERIFIED');
 assert.equal(f.sqlite.prepare("SELECT consultation_id FROM vision_proposals WHERE id='old'").get().consultation_id,null);
 f.sqlite.exec("INSERT INTO vision_session_images VALUES('image','session'); DELETE FROM consultations WHERE id='session'");
 assert.equal(f.sqlite.prepare("SELECT consultation_id FROM vision_session_images WHERE image_id='image'").get().consultation_id,null);
 assert.equal((await migratePreviewFeatures(f.deps)).status,'PASS');
 assert.equal(f.writes.filter(name=>name.startsWith('0101')).length,1);
});
