import {validateComparison} from './evidence-conflict.mjs';
import {assessMethodology} from './methodology-review.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function body(request){
 const reader=request.body?.getReader();if(!reader)return null;
 let size=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
export async function handleEvidence(request,env,staff,url){
 const m=url.pathname.match(/^\/v1\/products\/([A-Za-z0-9_-]{1,80})\/evidence(?:\/([A-Za-z0-9_-]{1,80}))?$/);
 if(!m)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const [,productId,evidenceId]=m;
 if(request.method==='GET'&&!evidenceId){
 const rows=await env.DB.prepare('SELECT * FROM product_evidence WHERE product_id=? ORDER BY created_at DESC LIMIT 100').bind(productId).all();
 return json({evidence:rows.results});
 }
 if(request.method==='POST'&&!evidenceId){
 const input=await body(request);
 if(!input||typeof input.claim!=='string'||!input.claim.trim()||input.claim.length>800||typeof input.sourceUrl!=='string'||input.sourceUrl.length>2048||!['manufacturer','regulatory','peer_reviewed','label'].includes(input.type))return json({error:'Invalid evidence'},400);
 let source;try{source=new URL(input.sourceUrl)}catch{return json({error:'Invalid source'},400);}
 if(source.protocol!=='https:'||source.username||source.password)return json({error:'Invalid source'},400);
 const comparison=input.comparison===undefined?null:validateComparison(input.comparison);
 if(input.comparison!==undefined&&!comparison)return json({error:'Invalid comparison'},400);
 const id=crypto.randomUUID();
 const result=await env.DB.prepare("INSERT INTO product_evidence(id,product_id,product_revision,source_url,claim,evidence_type,comparison_json) SELECT ?,id,revision,?,?,?,? FROM products WHERE id=?").bind(id,source.href,input.claim.trim(),input.type,comparison?JSON.stringify(comparison):null,productId).run();
 if(result.meta.changes!==1)return json({error:'Product not found'},404);
 return json({id,status:'draft'},201);
 }
 if(request.method==='PATCH'&&evidenceId){
 const input=await body(request);
 if(!input||!['verified','rejected','retracted'].includes(input.status))return json({error:'Invalid status'},400);
 const methodology=input.methodology===undefined?null:assessMethodology(input.methodology);
 if(input.methodology!==undefined&&(!methodology||input.status!=='verified'||!['low_concern','some_concern'].includes(methodology.status)))return json({error:'Invalid methodology review'},400);
 const result=await env.DB.batch([
 env.DB.prepare("UPDATE product_evidence SET review_status=?,reviewed_by=?,methodology_json=COALESCE(?,methodology_json) WHERE id=? AND product_id=? AND ((review_status='draft' AND ? IN ('verified','rejected')) OR (review_status='verified' AND ?='retracted')) AND (?<>'verified' OR evidence_type<>'peer_reviewed' OR ? IS NOT NULL) AND (?<>'verified' OR product_revision=(SELECT revision FROM products WHERE id=?))").bind(input.status,staff.id,methodology?JSON.stringify(methodology):null,evidenceId,productId,input.status,input.status,input.status,methodology?JSON.stringify(methodology):null,input.status,productId),
 env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(),staff.id,'evidence_'+input.status,evidenceId)
 ]);
 if(result[0].meta.changes!==1)return json({error:'Review transition denied'},409);
 return json({id:evidenceId,status:input.status});
 }
 return json({error:'Method not allowed'},405);
}
