// A fixed allowlist of additive Preview migrations. No production destination or arbitrary SQL input.
// API contracts and build guards follow preview-auth-migrate.mjs; this helper does not change its contract.
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {PREVIEW_AUTH_TARGET} from './preview-auth-migrate.mjs';

function freezeDeep(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freezeDeep(child);Object.freeze(value);}return value;}
export const PREVIEW_FEATURE_MIGRATIONS=freezeDeep([
 Object.freeze({name:'0092_inventory_batches.sql',sha256:'c95fc290216692bb718efc06178ca26e10fb4ae75fd26e6db34587c2efb24cff',objects:['inventory_batches','inventory_batches_product'],dependencies:{products:[['id','TEXT',1]],staff:[['id','TEXT',1]]},count:2}),
 Object.freeze({name:'0093_routine_drafts.sql',sha256:'7151d38ad0044ba8cb5f69ce80ec0ca9f5e4dc91bc0ab88edb2c084da7dde675',objects:['routines_customer_staff'],dependencies:{routines:[['id','TEXT',1],['customer_id','TEXT'],['staff_id','TEXT'],['plan_json','TEXT'],['status','TEXT'],['created_at','TEXT']]},alterTable:'routines',addedColumns:['revision','origin','write_token','updated_at'],count:6}),
 Object.freeze({name:'0095_vision_proposals.sql',sha256:'2ce339499359809e230f64b34cf4b20b7e90e95dff278223ab901bd13c4d3976',objects:['vision_proposals','vision_product_staff'],dependencies:{products:[['id','TEXT',1]],staff:[['id','TEXT',1]],ai_requests:[['id','TEXT',1]]},count:2}),
 Object.freeze({name:'0096_customer_memory.sql',sha256:'decbbf1b5839b0beac9c9d40e7cca5b8206a3f385d01bb3ee27fc507997a6b70',objects:['customer_memory','customer_memory_scope'],dependencies:{customers:[['id','TEXT',1]],staff:[['id','TEXT',1]]},count:2}),
 Object.freeze({name:'0098_ai_routines.sql',sha256:'20fe1588a4af56a5c4e5c8933d6548db3b0811cc0efb1f9cf8ed2ad59563deae',objects:['ai_routine_proposals','ai_routine_customer_staff'],dependencies:{customers:[['id','TEXT',1]],staff:[['id','TEXT',1]],ai_requests:[['id','TEXT',1]]},count:2}),
 Object.freeze({name:'0100_scientific_epoch.sql',sha256:'92a5690f9bdb7de9d5443eb24184c7d7c97daba786ed7eab3755afa70a3d637d',objects:['knowledge_epochs',...['products','product_evidence','ingredient_knowledge','ingredient_interactions','product_analysis'].flatMap(table=>['insert','update','delete'].map(op=>'scientific_epoch_'+table+'_'+op))],dependencies:{products:[['id','TEXT',1]],product_evidence:[['id','TEXT',1]],ingredient_knowledge:[['id','TEXT',1]],ingredient_interactions:[['id','TEXT',1]],product_analysis:[['product_id','TEXT',1]]},monitorTables:['products','product_evidence','ingredient_knowledge','ingredient_interactions','product_analysis'],epoch:true,count:17}),
 Object.freeze({name:'0101_vision_consultation_scope.sql',sha256:'56ea2c920f37fa3c9913deb8c715a2aa46c720b183de79ecc1435386a10ca439',objects:['vision_consultation_scope','vision_session_images'],dependencies:{vision_proposals:[['id','TEXT',1]],consultations:[['id','TEXT',1]],product_images:[['id','TEXT',1]]},alterTable:'vision_proposals',addedColumns:['consultation_id'],count:3})
]);
const target=PREVIEW_AUTH_TARGET,root=fileURLToPath(new URL('../../',import.meta.url));
const ledger='mh_preview_schema_migrations';
const ledgerSql="CREATE TABLE mh_preview_schema_migrations(name TEXT PRIMARY KEY,sha256 TEXT NOT NULL,checkpoint TEXT NOT NULL,commit_sha TEXT NOT NULL,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)";
const visionColumn='consultation_id TEXT REFERENCES consultations(id) ON DELETE CASCADE';
const normalized=sql=>String(sql).replace(/^CREATE TABLE IF NOT EXISTS /i,'CREATE TABLE ').replace(/\s+/g,' ').trim().replace(/;$/,'');
class Blocked extends Error{constructor(code){super(code);this.code=code;}}
const fail=code=>{throw new Blocked(code);};
function actualGitContext(){
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const head=git(['rev-parse','HEAD']);let branch=null,branchHead=null;
 try{branch=git(['symbolic-ref','--quiet','--short','HEAD']);}catch{}
 if(branch===null)try{branchHead=git(['rev-parse','--verify','refs/remotes/origin/'+target.branch]);}catch{}
 return {head,branch,branchHead};
}
async function defaultCheckpoint(checkpoint){
 const directory=resolve(root,'backend/.wrangler/preview-migration-checkpoints');await mkdir(directory,{recursive:true,mode:0o700});
 await writeFile(resolve(directory,'feature-'+checkpoint.migration.slice(0,4)+'-'+randomUUID()+'.json'),JSON.stringify(checkpoint,null,2)+'\n',{mode:0o600,flag:'wx'});return true;
}
function verifyColumns(columns,required){
 for(const [name,type,pk] of required){const column=columns.find(c=>c.name===name);if(!column||column.type?.toUpperCase()!==type||(pk!==undefined&&column.pk!==pk))fail('DEPENDENCY_SCHEMA_MISMATCH');}
}
function migrationStatements(spec,sql){
 if(!spec.epoch)return sql.replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
 // Only the checksum-pinned epoch migration accepts triggers. This is not a
 // general SQL parser: the entire file must match this closed DDL grammar.
 const statements=[];let remaining=sql.trim();
 while(remaining){
 const trigger=remaining.match(/^CREATE TRIGGER scientific_epoch_[a-z_]+ AFTER (?:INSERT|UPDATE|DELETE) ON [a-z_]+ BEGIN UPDATE knowledge_epochs SET revision=revision\+1 WHERE singleton=1; END;/);
 const plain=trigger?null:remaining.match(/^(?:CREATE TABLE knowledge_epochs\([^;]+\)|INSERT INTO knowledge_epochs\(singleton,revision\) VALUES\(1,1\));/);
 const match=trigger??plain;if(!match)fail('MIGRATION_CONTRACT_INVALID');
 statements.push(match[0].slice(0,-1).trim());remaining=remaining.slice(match[0].length).trim();
 }
 return statements;
}
function expectedObjects(spec,statements){
 const output=new Map();
 for(const sql of statements){const match=sql.match(/^CREATE (TABLE|INDEX|TRIGGER) ([a-z_]+)/);if(match)output.set(match[2],{type:match[1].toLowerCase(),sql:normalized(sql)});}
 if(output.size!==spec.objects.length||spec.objects.some(name=>!output.has(name)))fail('MIGRATION_CONTRACT_INVALID');return output;
}
function validateRoutineColumns(objects,columns,statements){
 const required=[['revision','INTEGER',1,'1'],['origin','TEXT',1,"'legacy_unverified'"],['write_token','TEXT',0,null],['updated_at','TEXT',0,null]];
 for(const [name,type,notnull,defaultValue] of required){const column=columns.find(c=>c.name===name);if(!column||column.type?.toUpperCase()!==type||column.notnull!==notnull||column.dflt_value!==defaultValue||column.pk!==0)fail('FEATURE_SCHEMA_MISMATCH');}
 const sql=normalized(objects.get('routines').sql);
 for(const statement of statements.filter(s=>s.startsWith('ALTER TABLE routines ADD COLUMN '))){if(!sql.includes(normalized(statement.slice('ALTER TABLE routines ADD COLUMN '.length))))fail('FEATURE_SCHEMA_MISMATCH');}
}
/** All injected dependencies are offline test seams, not CLI options or runtime SQL destinations. */
export async function migratePreviewFeatures({env=process.env,fetcher=fetch,gitContext=actualGitContext,loadMigration=name=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8'),loadMigrationNames=()=>readdir(new URL('../migrations/',import.meta.url)),saveCheckpoint=defaultCheckpoint,now=()=>new Date()}={}){
 const report={component:'preview-feature-migrations',status:'BLOCKED',migrations:[],writeAttempted:false};let stage='build_guard';
 try{
 if(env.WORKERS_CI!=='1'||env.CI!=='true')fail('WORKERS_BUILD_CONTEXT_UNAVAILABLE');
 if(env.WORKERS_CI_BRANCH!==target.branch)return {...report,status:env.WORKERS_CI_BRANCH?'SKIPPED':'BLOCKED',reason:env.WORKERS_CI_BRANCH?'NON_TARGET_BRANCH':'BUILD_BRANCH_UNAVAILABLE'};
 if(!/^[a-f0-9]{40}$/.test(env.WORKERS_CI_COMMIT_SHA??''))fail('BUILD_COMMIT_UNAVAILABLE');
 const git=await gitContext();if(git.head!==env.WORKERS_CI_COMMIT_SHA||(git.branch!==target.branch&&!(git.branch===null&&git.branchHead===git.head)))fail('BUILD_PROVENANCE_MISMATCH');
 if(env.CLOUDFLARE_ACCOUNT_ID!==undefined&&env.CLOUDFLARE_ACCOUNT_ID!==target.accountId)fail('ACCOUNT_ID_MISMATCH');
 if(typeof env.CLOUDFLARE_API_TOKEN!=='string'||!env.CLOUDFLARE_API_TOKEN.trim())fail('BUILD_CREDENTIALS_UNAVAILABLE');
 const apiRoot='https://api.cloudflare.com/client/v4/accounts/'+target.accountId,databasePath='/d1/database/'+target.databaseId;
 async function api(path,body){
 if(!['',databasePath,databasePath+'/query',databasePath+'/time_travel/bookmark'].includes(path)||path.includes(target.productionDatabaseId))fail('DESTINATION_REJECTED');
 let response;try{response=await fetcher(apiRoot+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});}catch{fail('CLOUDFLARE_NETWORK_UNAVAILABLE');}
 if(!response.ok)fail(response.status===401||response.status===403?'CLOUDFLARE_PERMISSION_UNAVAILABLE':'CLOUDFLARE_HTTP_FAILURE');
 const reader=response.body?.getReader();if(!reader)fail('CLOUDFLARE_RESPONSE_INVALID');let raw='',size=0;const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1048576){await reader.cancel();fail('CLOUDFLARE_RESPONSE_TOO_LARGE');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 let data;try{data=JSON.parse(raw);}catch{fail('CLOUDFLARE_RESPONSE_INVALID');}if(data?.success!==true||data.result===undefined)fail('CLOUDFLARE_API_REJECTED');return data.result;
 }
 async function query(batch){const results=await api(databasePath+'/query',{batch});if(!Array.isArray(results)||results.length!==batch.length||results.some(r=>r.success!==true||!Array.isArray(r.results)))fail('DATABASE_QUERY_UNVERIFIED');return results.map(r=>r.results);}
 stage='identity';const account=await api('');if(account?.id!==target.accountId)fail('ACCOUNT_IDENTITY_MISMATCH');const database=await api(databasePath);if(database?.uuid!==target.databaseId||database?.name!==target.databaseName)fail('DATABASE_IDENTITY_MISMATCH');
 const known=new Set((await loadMigrationNames()).filter(name=>/^\d{4}_[A-Za-z0-9_-]+\.sql$/.test(name)));
 for(const spec of PREVIEW_FEATURE_MIGRATIONS){
 const item={migration:spec.name,status:'BLOCKED',writeAttempted:false,checkpointSaved:false};report.migrations.push(item);let itemStage='migration_contract';
 try{
 const sql=await loadMigration(spec.name);if(createHash('sha256').update(sql).digest('hex')!==spec.sha256)fail('MIGRATION_CHECKSUM_MISMATCH');
 const statements=migrationStatements(spec,sql);if(statements.length!==spec.count)fail('MIGRATION_CONTRACT_INVALID');const expected=expectedObjects(spec,statements);
 async function readState(){
 const names=[...new Set([...Object.keys(spec.dependencies),...spec.objects,ledger,'d1_migrations'])];
 const changedTables=[...new Set([...expected].filter(([,definition])=>definition.type==='table').map(([name])=>name).concat(spec.alterTable?[spec.alterTable]:[],spec.monitorTables??[]))];
 const [rows]=await query([{sql:"SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name IN ("+names.map(name=>"'"+name+"'").join(',')+") OR (type='trigger' AND tbl_name IN ("+changedTables.map(name=>"'"+name+"'").join(',')+")) ORDER BY name"}]);
 if(rows.some(row=>row.type==='trigger'&&!expected.has(row.name)))fail('FEATURE_TRIGGERS_REQUIRE_REVIEW');
 const objects=new Map(rows.map(row=>[row.name,row]));if(objects.size!==rows.length||rows.some(row=>!names.includes(row.name)))fail('SCHEMA_METADATA_INVALID');
 for(const table of Object.keys(spec.dependencies))if(objects.get(table)?.type!=='table')fail('DEPENDENCY_SCHEMA_MISSING');
 if(objects.has(ledger)&&(objects.get(ledger).type!=='table'||normalized(objects.get(ledger).sql)!==normalized(ledgerSql)))fail('MIGRATION_LEDGER_SCHEMA_MISMATCH');
 if(objects.has('d1_migrations')&&objects.get('d1_migrations').type!=='table')fail('MIGRATION_HISTORY_INVALID');
 const tables=Object.keys(spec.dependencies),batch=tables.map(table=>({sql:'PRAGMA table_info('+table+')'}));
 if(objects.has(ledger))batch.push({sql:'SELECT name,sha256 FROM mh_preview_schema_migrations WHERE name=?',params:[spec.name]});
 if(objects.has('d1_migrations'))batch.push({sql:'SELECT name FROM d1_migrations ORDER BY name LIMIT 1001'});
 const values=await query(batch),columns=new Map();tables.forEach((table,i)=>{columns.set(table,values[i]);verifyColumns(values[i],spec.dependencies[table]);});let offset=tables.length;
 const entries=objects.has(ledger)?values[offset++]:[],history=objects.has('d1_migrations')?values[offset]:[];
 if(entries.length>1||entries.some(entry=>entry.name!==spec.name||entry.sha256!==spec.sha256))fail('MIGRATION_CHECKSUM_MISMATCH');
 if(history.length>1000||new Set(history.map(row=>row.name)).size!==history.length||history.some(row=>typeof row.name!=='string'||!known.has(row.name)))fail('MIGRATION_HISTORY_REQUIRES_REVIEW');
 const tracked=entries.length===1||history.some(row=>row.name===spec.name);
 const present=spec.objects.filter(name=>objects.has(name));
 const added=spec.alterTable?spec.addedColumns.filter(name=>columns.get(spec.alterTable).some(column=>column.name===name)):[];
 if(present.length===0&&added.length===0){if(tracked)fail('HISTORY_SCHEMA_MISMATCH');return 'pending';}
 if(present.length!==spec.objects.length||(spec.alterTable&&added.length!==spec.addedColumns.length))fail('PARTIAL_FEATURE_SCHEMA_REQUIRES_REVIEW');
 for(const [name,definition] of expected){const current=objects.get(name);if(current.type!==definition.type||normalized(current.sql).replace(name==='vision_proposals'?', '+visionColumn+')':'\0',')')!==definition.sql)fail('FEATURE_SCHEMA_MISMATCH');}
 if(spec.alterTable==='vision_proposals'){
 const column=columns.get('vision_proposals').find(c=>c.name==='consultation_id');
 if(column.type!=='TEXT'||column.pk!==0||column.notnull!==0||column.dflt_value!==null||!normalized(objects.get('vision_proposals').sql).endsWith(', '+visionColumn+')'))fail('FEATURE_SCHEMA_MISMATCH');
 }
 if(spec.alterTable==='routines'){
 validateRoutineColumns(objects,columns.get(spec.alterTable),statements);
 const [backfill]=await query([{sql:'SELECT COUNT(*) AS missing FROM routines WHERE updated_at IS NULL AND created_at IS NOT NULL'}]);if(backfill[0]?.missing!==0)fail('ROUTINE_BACKFILL_UNVERIFIED');
 }
 if(spec.epoch){
 const [state]=await query([{sql:'SELECT singleton,revision,typeof(revision) AS revision_type FROM knowledge_epochs ORDER BY singleton'}]);
 if(state.length!==1||state[0].singleton!==1||state[0].revision_type!=='integer'||!Number.isSafeInteger(state[0].revision)||state[0].revision<1)fail('SCIENTIFIC_EPOCH_STATE_INVALID');
 }
 if(!tracked)fail('UNTRACKED_FEATURE_SCHEMA_REQUIRES_REVIEW');return 'applied';
 }
 itemStage='schema_preflight';if(await readState()==='applied'){item.status='PASS';item.reason='ALREADY_APPLIED';continue;}
 itemStage='checkpoint';const checkpoint=await api(databasePath+'/time_travel/bookmark');if(typeof checkpoint?.bookmark!=='string'||! /^[A-Za-z0-9_-]{10,256}$/.test(checkpoint.bookmark))fail('RECOVERY_CHECKPOINT_UNAVAILABLE');
 const record={accountId:target.accountId,databaseId:target.databaseId,databaseName:target.databaseName,migration:spec.name,sha256:spec.sha256,commit:env.WORKERS_CI_COMMIT_SHA,bookmark:checkpoint.bookmark,createdAt:now().toISOString()};
 if(await saveCheckpoint(record)!==true)fail('RECOVERY_CHECKPOINT_NOT_SAVED');item.checkpointSaved=true;
 const batch=[{sql:ledgerSql.replace('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ')},{sql:'INSERT INTO mh_preview_schema_migrations(name,sha256,checkpoint,commit_sha) VALUES(?,?,?,?)',params:[spec.name,spec.sha256,checkpoint.bookmark,env.WORKERS_CI_COMMIT_SHA]},...statements.map(sql=>({sql}))];
 itemStage='apply';item.writeAttempted=true;report.writeAttempted=true;
 try{await query(batch);}catch(error){itemStage='verify_uncertain_write';if(await readState()==='applied'){item.status='PASS';item.reason='VERIFIED_AFTER_UNCERTAIN_WRITE';continue;}if(error instanceof Blocked&&error.code==='CLOUDFLARE_PERMISSION_UNAVAILABLE')fail(error.code);fail('MIGRATION_WRITE_UNCERTAIN');}
 itemStage='verify';if(await readState()!=='applied')fail('MIGRATION_POSTCHECK_FAILED');item.status='PASS';item.reason='APPLIED_AND_VERIFIED';
 }catch(error){item.reason=error instanceof Blocked?error.code:'PREVIEW_MIGRATION_UNAVAILABLE';item.stage=itemStage;}
 }
 const passed=report.migrations.filter(item=>item.status==='PASS').length;report.status=passed===PREVIEW_FEATURE_MIGRATIONS.length?'PASS':passed?'PARTIAL':'BLOCKED';report.commit=env.WORKERS_CI_COMMIT_SHA;return report;
 }catch(error){return {...report,reason:error instanceof Blocked?error.code:'PREVIEW_MIGRATION_UNAVAILABLE',stage};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const report=await migratePreviewFeatures();console.log(JSON.stringify(report));if(['BLOCKED','PARTIAL'].includes(report.status)&&process.env.WORKERS_CI==='1'&&process.env.WORKERS_CI_BRANCH===target.branch)process.exitCode=2;}
