// Deliberately limited to the owner-authorized Preview authentication migration.
// Cloudflare Builds variables: https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
// D1 API: https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/query/
// Checkpoint: https://developers.cloudflare.com/api/resources/d1/subresources/database/subresources/time_travel/methods/get_bookmark/
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const PREVIEW_AUTH_TARGET=Object.freeze({
 branch:'integration/unified-v4-remediation',accountId:'e48c4467f00d109f56710d25136bce85',
 databaseId:'e440936e-79f2-4656-9f1e-1465f504d1b8',databaseName:'mh-beauty-v4-test-db',
 productionDatabaseId:'562d2bf8-df4f-4a4f-aeb7-e945380b974d',migration:'0097_authentication.sql',
 migrationSha256:'3d14f2bd93eb9c52f1c6688e8c668125a9ecd52a71d922c3771c31d1cbf70dc8'
});
const root=fileURLToPath(new URL('../../',import.meta.url));
const migrationUrl=new URL('../migrations/0097_authentication.sql',import.meta.url);
const ledger='mh_preview_schema_migrations';
const ledgerSql="CREATE TABLE mh_preview_schema_migrations(name TEXT PRIMARY KEY,sha256 TEXT NOT NULL,checkpoint TEXT NOT NULL,commit_sha TEXT NOT NULL,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)";
const names=['staff','sessions','auth_credentials','auth_setup_claim','auth_rate_limits','auth_rate_expiry',ledger,'d1_migrations'];
const schemaQuery="SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name IN ('staff','sessions','auth_credentials','auth_setup_claim','auth_rate_limits','auth_rate_expiry','mh_preview_schema_migrations','d1_migrations') ORDER BY name";
const normalized=sql=>String(sql).replace(/^CREATE TABLE IF NOT EXISTS /i,'CREATE TABLE ').replace(/\s+/g,' ').trim().replace(/;$/,'');
class Blocked extends Error {constructor(code){super(code);this.code=code;}}
const fail=code=>{throw new Blocked(code);};
function actualGitContext(){
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const head=git(['rev-parse','HEAD']);let branch;
 try{branch=git(['symbolic-ref','--quiet','--short','HEAD']);}catch{branch=null;}
 let branchHead=null;if(branch===null)try{branchHead=git(['rev-parse','--verify','refs/remotes/origin/'+PREVIEW_AUTH_TARGET.branch]);}catch{}
 return {head,branch,branchHead};
}
async function defaultCheckpoint(checkpoint){
 const directory=resolve(root,'backend/.wrangler/preview-migration-checkpoints');
 await mkdir(directory,{recursive:true,mode:0o700});
 const path=resolve(directory,'auth-0097-'+randomUUID()+'.json');
 await writeFile(path,JSON.stringify(checkpoint,null,2)+'\n',{mode:0o600,flag:'wx'});
 return true;
}
function assertCore(columns,expected){
 for(const [name,type,pk] of expected){const found=columns.find(c=>c.name===name);if(!found||found.type?.toUpperCase()!==type||(pk!==undefined&&found.pk!==pk))fail('BASE_SCHEMA_MISMATCH');}
}
function describeState(objects,columns,history,entries,statements){
 const byName=new Map(objects.map(o=>[o.name,o]));
 if(byName.size!==objects.length||objects.some(o=>!names.includes(o.name)))fail('SCHEMA_METADATA_INVALID');
 if(byName.get('staff')?.type!=='table'||byName.get('sessions')?.type!=='table')fail('BASE_SCHEMA_MISSING');
 assertCore(columns.staff,[['id','TEXT',1],['role','TEXT'],['active','INTEGER']]);
 assertCore(columns.sessions,[['token_hash','TEXT',1],['staff_id','TEXT'],['expires_at','INTEGER'],['revoked','INTEGER']]);
 const expectedDdl=new Map(statements.slice(0,4).map(sql=>{const match=sql.match(/^CREATE (?:TABLE|INDEX) (auth_[a-z_]+)/);if(!match)fail('MIGRATION_CONTRACT_INVALID');return [match[1],normalized(sql)];}));
 const present=[...expectedDdl.keys()].filter(name=>byName.has(name));
 const startedAt=columns.sessions.find(c=>c.name==='started_at');
 const applied=history.some(row=>row.name===PREVIEW_AUTH_TARGET.migration);
 if(entries.length>1)fail('MIGRATION_LEDGER_INVALID');
 if(entries[0]&&(entries[0].name!==PREVIEW_AUTH_TARGET.migration||entries[0].sha256!==PREVIEW_AUTH_TARGET.migrationSha256))fail('MIGRATION_CHECKSUM_MISMATCH');
 if(byName.has(ledger)&&normalized(byName.get(ledger).sql)!==normalized(ledgerSql))fail('MIGRATION_LEDGER_SCHEMA_MISMATCH');
 if(present.length===0&&!startedAt){if(applied||entries.length)fail('HISTORY_SCHEMA_MISMATCH');return 'pending';}
 if(present.length!==expectedDdl.size||!startedAt)fail('PARTIAL_AUTH_SCHEMA_REQUIRES_REVIEW');
 for(const [name,sql] of expectedDdl)if(normalized(byName.get(name).sql)!==sql)fail('AUTH_SCHEMA_MISMATCH');
 if(startedAt.type?.toUpperCase()!=='INTEGER'||startedAt.notnull!==0||startedAt.pk!==0||startedAt.dflt_value!==null)fail('AUTH_SCHEMA_MISMATCH');
 if(!applied&&!entries.length)fail('UNTRACKED_AUTH_SCHEMA_REQUIRES_REVIEW');
 return 'applied';
}
/** Dependencies are injection seams for offline tests, never CLI-controlled destinations/SQL. */
export async function migratePreviewAuthentication({env=process.env,fetcher=fetch,gitContext=actualGitContext,loadMigration=()=>readFile(migrationUrl,'utf8'),loadMigrationNames=()=>readdir(new URL('../migrations/',import.meta.url)),saveCheckpoint=defaultCheckpoint,now=()=>new Date()}={}){
 let stage='build_guard',writeAttempted=false,checkpointSaved=false;
 const report={component:'preview-auth-migration',migration:PREVIEW_AUTH_TARGET.migration,status:'BLOCKED',writeAttempted:false,checkpointSaved:false};
 try{
 if(env.WORKERS_CI!=='1'||env.CI!=='true')fail('WORKERS_BUILD_CONTEXT_UNAVAILABLE');
 if(env.WORKERS_CI_BRANCH!==PREVIEW_AUTH_TARGET.branch){report.status=env.WORKERS_CI_BRANCH?'SKIPPED':'BLOCKED';report.reason=env.WORKERS_CI_BRANCH?'NON_TARGET_BRANCH':'BUILD_BRANCH_UNAVAILABLE';return report;}
 if(!/^[a-f0-9]{40}$/.test(env.WORKERS_CI_COMMIT_SHA??''))fail('BUILD_COMMIT_UNAVAILABLE');
 const git=await gitContext();
 if(git.head!==env.WORKERS_CI_COMMIT_SHA||(git.branch!==PREVIEW_AUTH_TARGET.branch&&!(git.branch===null&&git.branchHead===git.head)))fail('BUILD_PROVENANCE_MISMATCH');
 if(env.CLOUDFLARE_ACCOUNT_ID!==undefined&&env.CLOUDFLARE_ACCOUNT_ID!==PREVIEW_AUTH_TARGET.accountId)fail('ACCOUNT_ID_MISMATCH');
 if(typeof env.CLOUDFLARE_API_TOKEN!=='string'||!env.CLOUDFLARE_API_TOKEN.trim())fail('BUILD_CREDENTIALS_UNAVAILABLE');
 stage='migration_contract';
 const migration=await loadMigration();
 if(createHash('sha256').update(migration).digest('hex')!==PREVIEW_AUTH_TARGET.migrationSha256)fail('MIGRATION_CHECKSUM_MISMATCH');
 const statements=migration.split(';').map(sql=>sql.trim()).filter(Boolean);
 if(statements.length!==5||statements[4]!=='ALTER TABLE sessions ADD COLUMN started_at INTEGER')fail('MIGRATION_CONTRACT_INVALID');
 const knownMigrations=new Set((await loadMigrationNames()).filter(name=>/^\d{4}_[A-Za-z0-9_-]+\.sql$/.test(name)));
 const apiRoot='https://api.cloudflare.com/client/v4/accounts/'+PREVIEW_AUTH_TARGET.accountId;
 const databasePath='/d1/database/'+PREVIEW_AUTH_TARGET.databaseId;
 async function api(path,body){
 if(!['','/d1/database/'+PREVIEW_AUTH_TARGET.databaseId,databasePath+'/query',databasePath+'/time_travel/bookmark'].includes(path)||path.includes(PREVIEW_AUTH_TARGET.productionDatabaseId))fail('DESTINATION_REJECTED');
 let response;try{response=await fetcher(apiRoot+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});}catch{fail('CLOUDFLARE_NETWORK_UNAVAILABLE');}
 if(!response.ok)fail(response.status===401||response.status===403?'CLOUDFLARE_PERMISSION_UNAVAILABLE':'CLOUDFLARE_HTTP_FAILURE');
 const reader=response.body?.getReader();if(!reader)fail('CLOUDFLARE_RESPONSE_INVALID');
 let text='',size=0;const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1048576){await reader.cancel();fail('CLOUDFLARE_RESPONSE_TOO_LARGE');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
 let payload;try{payload=JSON.parse(text);}catch{fail('CLOUDFLARE_RESPONSE_INVALID');}
 if(payload?.success!==true||payload.result===undefined)fail('CLOUDFLARE_API_REJECTED');
 return payload.result;
 }
 async function query(batch){
 const results=await api(databasePath+'/query',{batch});
 if(!Array.isArray(results)||results.length!==batch.length||results.some(r=>r.success!==true||!Array.isArray(r.results)))fail('DATABASE_QUERY_UNVERIFIED');
 return results.map(result=>result.results);
 }
 stage='identity';
 const account=await api('');if(account?.id!==PREVIEW_AUTH_TARGET.accountId)fail('ACCOUNT_IDENTITY_MISMATCH');
 const database=await api(databasePath);if(database?.uuid!==PREVIEW_AUTH_TARGET.databaseId||database?.name!==PREVIEW_AUTH_TARGET.databaseName)fail('DATABASE_IDENTITY_MISMATCH');
 async function readState(){
 const [objects]=await query([{sql:schemaQuery}]);
 const byName=new Map(objects.map(o=>[o.name,o]));
 if(byName.get('staff')?.type!=='table'||byName.get('sessions')?.type!=='table')fail('BASE_SCHEMA_MISSING');
 if(byName.has(ledger)&&(byName.get(ledger).type!=='table'||normalized(byName.get(ledger).sql)!==normalized(ledgerSql)))fail('MIGRATION_LEDGER_SCHEMA_MISMATCH');
 const batch=[{sql:'PRAGMA table_info(staff)'},{sql:'PRAGMA table_info(sessions)'}];
 if(byName.has('d1_migrations')){if(byName.get('d1_migrations').type!=='table')fail('MIGRATION_HISTORY_INVALID');batch.push({sql:'SELECT name FROM d1_migrations ORDER BY name LIMIT 1001'});}
 if(byName.has(ledger))batch.push({sql:'SELECT name,sha256 FROM mh_preview_schema_migrations WHERE name=?',params:[PREVIEW_AUTH_TARGET.migration]});
 const rows=await query(batch);let offset=2;
 const history=byName.has('d1_migrations')?rows[offset++]:[];
 if(history.length>1000||new Set(history.map(row=>row.name)).size!==history.length||history.some(row=>typeof row.name!=='string'||!knownMigrations.has(row.name)))fail('MIGRATION_HISTORY_REQUIRES_REVIEW');
 const entries=byName.has(ledger)?rows[offset]:[];
 return describeState(objects,{staff:rows[0],sessions:rows[1]},history,entries,statements);
 }
 stage='schema_preflight';
 if(await readState()==='applied'){return {...report,status:'PASS',reason:'ALREADY_APPLIED',commit:env.WORKERS_CI_COMMIT_SHA};}
 stage='checkpoint';
 const checkpoint=await api(databasePath+'/time_travel/bookmark');
 if(typeof checkpoint?.bookmark!=='string'||! /^[A-Za-z0-9_-]{10,256}$/.test(checkpoint.bookmark))fail('RECOVERY_CHECKPOINT_UNAVAILABLE');
 const record={accountId:PREVIEW_AUTH_TARGET.accountId,databaseId:PREVIEW_AUTH_TARGET.databaseId,databaseName:PREVIEW_AUTH_TARGET.databaseName,migration:PREVIEW_AUTH_TARGET.migration,sha256:PREVIEW_AUTH_TARGET.migrationSha256,commit:env.WORKERS_CI_COMMIT_SHA,bookmark:checkpoint.bookmark,createdAt:now().toISOString()};
 if(await saveCheckpoint(record)!==true)fail('RECOVERY_CHECKPOINT_NOT_SAVED');checkpointSaved=true;
 // One REST batch: ledger uniqueness and DDL either commit together or none does.
 const batch=[{sql:ledgerSql.replace('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ')},{sql:'INSERT INTO mh_preview_schema_migrations(name,sha256,checkpoint,commit_sha) VALUES(?,?,?,?)',params:[PREVIEW_AUTH_TARGET.migration,PREVIEW_AUTH_TARGET.migrationSha256,checkpoint.bookmark,env.WORKERS_CI_COMMIT_SHA]},...statements.map(sql=>({sql}))];
 stage='apply';writeAttempted=true;
 try{await query(batch);}catch(error){
 // Never resend a write after a timeout. Inspect once: another build may have committed it.
 stage='verify_uncertain_write';
 if(await readState()==='applied')return {...report,status:'PASS',reason:'VERIFIED_AFTER_UNCERTAIN_WRITE',writeAttempted,checkpointSaved,commit:env.WORKERS_CI_COMMIT_SHA};
 if(error instanceof Blocked&&error.code==='CLOUDFLARE_PERMISSION_UNAVAILABLE')fail(error.code);
 fail('MIGRATION_WRITE_UNCERTAIN');
 }
 stage='verify';if(await readState()!=='applied')fail('MIGRATION_POSTCHECK_FAILED');
 return {...report,status:'PASS',reason:'APPLIED_AND_VERIFIED',writeAttempted,checkpointSaved,commit:env.WORKERS_CI_COMMIT_SHA};
 }catch(error){return {...report,reason:error instanceof Blocked?error.code:'PREVIEW_MIGRATION_UNAVAILABLE',stage,writeAttempted,checkpointSaved};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const report=await migratePreviewAuthentication();console.log(JSON.stringify(report));
 if(report.status==='BLOCKED'&&process.env.WORKERS_CI==='1'&&process.env.WORKERS_CI_BRANCH===PREVIEW_AUTH_TARGET.branch)process.exitCode=2;
}
