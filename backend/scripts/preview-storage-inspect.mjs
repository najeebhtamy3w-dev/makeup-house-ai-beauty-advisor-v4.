// Read-only inspection, never provisioning or binding. Official contract:
// https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/list/
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {PREVIEW_AUTH_TARGET} from './preview-auth-migrate.mjs';
const target=PREVIEW_AUTH_TARGET,root=fileURLToPath(new URL('../../',import.meta.url));
const jurisdictions=Object.freeze(['default','eu','us']);
const productionBucket='mh-beauty-v4-images';
const PAGE_SIZE=100,MAX_PAGES=10,MAX_BUCKETS=1000,MAX_BYTES=262144,MAX_CANDIDATES=20;
class Blocked extends Error{constructor(code){super(code);this.code=code;}}
const fail=code=>{throw new Blocked(code);};
function actualGitContext(){
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const head=git(['rev-parse','HEAD']);let branch=null,branchHead=null;
 try{branch=git(['symbolic-ref','--quiet','--short','HEAD']);}catch{}
 if(branch===null)try{branchHead=git(['rev-parse','--verify','refs/remotes/origin/'+target.branch]);}catch{}
 return {head,branch,branchHead};
}
function validBucketName(name){return typeof name==='string'&&name.length>=3&&name.length<=64&&/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(name);}
function candidate(name){return name!==productionBucket&&/^mh-beauty-v4(?:-|$)/.test(name)&&/(?:^|-)(?:test|preview|staging)(?:-|$)/.test(name);}
async function boundedJSON(response){
 const reader=response.body?.getReader();if(!reader)fail('CLOUDFLARE_RESPONSE_INVALID');let raw='',size=0;const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES){await reader.cancel();fail('CLOUDFLARE_RESPONSE_TOO_LARGE');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 let payload;try{payload=JSON.parse(raw);}catch{fail('CLOUDFLARE_RESPONSE_INVALID');}
 if(payload?.success!==true||!payload.result||typeof payload.result!=='object'||Array.isArray(payload.result))fail('CLOUDFLARE_API_REJECTED');return payload;
}
/** Injectable dependencies are offline test seams, never CLI-selected destinations. */
export async function inspectPreviewStorage({env=process.env,fetcher=fetch,gitContext=actualGitContext}={}){
 const report={component:'preview-storage-inspection',status:'BLOCKED',readOnly:true,writeAttempted:false,bindingVerified:false,accountExhaustive:false,jurisdictions:[],previewBucketCandidates:[],productionBucketExcluded:true,candidatesTruncated:false};let stage='build_guard';
 try{
 if(env.WORKERS_CI!=='1'||env.CI!=='true')fail('WORKERS_BUILD_CONTEXT_UNAVAILABLE');
 if(env.WORKERS_CI_BRANCH!==target.branch)return {...report,status:env.WORKERS_CI_BRANCH?'SKIPPED':'BLOCKED',reason:env.WORKERS_CI_BRANCH?'NON_TARGET_BRANCH':'BUILD_BRANCH_UNAVAILABLE'};
 if(!/^[a-f0-9]{40}$/.test(env.WORKERS_CI_COMMIT_SHA??''))fail('BUILD_COMMIT_UNAVAILABLE');
 const git=await gitContext();if(git.head!==env.WORKERS_CI_COMMIT_SHA||(git.branch!==target.branch&&!(git.branch===null&&git.branchHead===git.head)))fail('BUILD_PROVENANCE_MISMATCH');
 if(env.CLOUDFLARE_ACCOUNT_ID!==undefined&&env.CLOUDFLARE_ACCOUNT_ID!==target.accountId)fail('ACCOUNT_ID_MISMATCH');
 if(typeof env.CLOUDFLARE_API_TOKEN!=='string'||!env.CLOUDFLARE_API_TOKEN.trim()||env.CLOUDFLARE_API_TOKEN.length>16384)fail('BUILD_CREDENTIALS_UNAVAILABLE');
 const apiRoot='https://api.cloudflare.com/client/v4/accounts/'+target.accountId;
 async function read(path,jurisdiction){
 if(path!==''&&!path.startsWith('/r2/buckets?'))fail('DESTINATION_REJECTED');
 let response;try{response=await fetcher(apiRoot+path,{method:'GET',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN.trim(),Accept:'application/json',...(jurisdiction?{'cf-r2-jurisdiction':jurisdiction}:{})},redirect:'error',signal:AbortSignal.timeout(15000)});}catch{fail('CLOUDFLARE_NETWORK_UNAVAILABLE');}
 if(!response.ok)fail(response.status===401||response.status===403?'CLOUDFLARE_PERMISSION_UNAVAILABLE':'CLOUDFLARE_HTTP_FAILURE');
 return boundedJSON(response);
 }
 stage='account_identity';const account=await read('');if(account.result.id!==target.accountId)fail('ACCOUNT_IDENTITY_MISMATCH');
 stage='bucket_metadata';const candidates=[];let productionObserved=false;
 for(const jurisdiction of jurisdictions){
 const item={jurisdiction,status:'BLOCKED',pages:0,bucketsInspected:0};report.jurisdictions.push(item);const seenNames=new Set(),seenCursors=new Set(),found=[];let cursor=null;
 try{
 while(true){
 if(item.pages>=MAX_PAGES)fail('R2_PAGE_LIMIT_EXCEEDED');
 const params=new URLSearchParams({name_contains:'mh-beauty-v4',order:'name',direction:'asc',per_page:String(PAGE_SIZE)});if(cursor!==null)params.set('cursor',cursor);
 const payload=await read('/r2/buckets?'+params.toString(),jurisdiction),buckets=payload.result.buckets,info=payload.result_info;
 if(!Array.isArray(buckets)||buckets.length>PAGE_SIZE||!info||!Number.isSafeInteger(info.total_count)||info.total_count<0||(info.per_page!==undefined&&(!Number.isSafeInteger(info.per_page)||info.per_page<1||info.per_page>1000)))fail('R2_METADATA_INVALID');
 item.pages++;
 for(const bucket of buckets){
 if(!bucket||!validBucketName(bucket.name)||(bucket.jurisdiction!==undefined&&bucket.jurisdiction!==jurisdiction)||seenNames.has(bucket.name))fail('R2_METADATA_INVALID');
 seenNames.add(bucket.name);if(seenNames.size>MAX_BUCKETS)fail('R2_BUCKET_LIMIT_EXCEEDED');
 if(bucket.name===productionBucket)productionObserved=true;
 if(candidate(bucket.name))found.push({name:bucket.name,jurisdiction});
 }
 const next=info.cursor;if(next===undefined||next===null||next==='')break;
 if(typeof next!=='string'||next.length>2048||/[\u0000-\u001f\u007f]/u.test(next)||seenCursors.has(next))fail('R2_CURSOR_INVALID');seenCursors.add(next);cursor=next;
 }
 item.status='PASS';item.reason='READ_ONLY_METADATA_VERIFIED';item.bucketsInspected=seenNames.size;candidates.push(...found);
 }catch(error){item.reason=error instanceof Blocked?error.code:'R2_INSPECTION_UNAVAILABLE';}
 }
 const sorted=candidates.sort((a,b)=>a.name.localeCompare(b.name)||a.jurisdiction.localeCompare(b.jurisdiction));report.previewBucketCandidates=sorted.slice(0,MAX_CANDIDATES);report.candidatesTruncated=sorted.length>MAX_CANDIDATES;report.productionBucketObserved=productionObserved;
 const complete=report.jurisdictions.filter(item=>item.status==='PASS').length;report.status=complete===jurisdictions.length?'PASS':complete?'PARTIAL':'BLOCKED';
 report.reason=complete===jurisdictions.length?(sorted.length?'PREVIEW_BUCKET_CANDIDATES_FOUND':'NO_MATCH_IN_INSPECTED_JURISDICTIONS'):'JURISDICTION_INSPECTION_INCOMPLETE';report.commit=env.WORKERS_CI_COMMIT_SHA;return report;
 }catch(error){return {...report,reason:error instanceof Blocked?error.code:'PREVIEW_STORAGE_INSPECTION_UNAVAILABLE',stage};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const report=await inspectPreviewStorage();console.log(JSON.stringify(report));if(['BLOCKED','PARTIAL'].includes(report.status)&&process.env.WORKERS_CI==='1'&&process.env.WORKERS_CI_BRANCH===target.branch)process.exitCode=2;}
