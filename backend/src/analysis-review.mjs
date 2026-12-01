import {evidenceFingerprint,POLICY_VERSION} from './analysis-cache.mjs';
import {retrieveEvidence} from './knowledge.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export function validateAnalysis(a,evidence){
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['summary','claims','limitations'].includes(k)))return false;
 if(typeof a.summary!=='string'||!a.summary.trim()||a.summary.length>1000||!Array.isArray(a.claims)||a.claims.length>12||!Array.isArray(a.limitations)||a.limitations.length>10)return false;
 const ids=new Set(evidence.map(e=>e.id));
 return a.limitations.every(x=>typeof x==='string'&&x.length<=300)&&a.claims.every(c=>c&&typeof c.text==='string'&&c.text.trim()&&c.text.length<=400&&Array.isArray(c.evidenceIds)&&c.evidenceIds.length>0&&c.evidenceIds.every(id=>ids.has(id)))&&JSON.stringify(a).length<=6000;
}
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;
 let size=0,raw='';const d=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return null;}raw+=d.decode(value,{stream:true});}return JSON.parse(raw+d.decode());}catch{return null;}finally{reader.releaseLock();}
}
export async function handleAnalysisReview(request,env,staff,url){
 const m=url.pathname.match(/^\/v1\/products\/([A-Za-z0-9_-]{1,80})\/analysis$/);if(!m)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const p=await env.DB.prepare("SELECT id,revision,ingredients_json FROM products WHERE id=? AND review_status='verified'").bind(m[1]).first();if(!p)return json({error:'Verified product required'},404);
 const evidence=await retrieveEvidence(env.DB,[p]),hash=await evidenceFingerprint(p,evidence),key=[p.id,p.revision,hash,POLICY_VERSION];
 if(request.method==='GET'){
 const row=await env.DB.prepare('SELECT analysis_json,review_status FROM product_analysis WHERE product_id=? AND product_revision=? AND evidence_hash=? AND policy_version=?').bind(...key).first();
 return json({revision:p.revision,evidenceHash:hash,record:row??null});
 }
 const input=await read(request);if(!input||input.evidenceHash!==hash)return json({error:'Evidence conflict'},409);
 if(request.method==='POST'){
 if(!validateAnalysis(input.analysis,evidence))return json({error:'Invalid analysis'},400);
 const r=await env.DB.prepare("INSERT INTO product_analysis(product_id,product_revision,evidence_hash,policy_version,analysis_json) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING").bind(...key,JSON.stringify(input.analysis)).run();
 return r.meta.changes===1?json({status:'draft'},201):json({error:'Analysis already exists'},409);
 }
 if(request.method==='PATCH'){
 if(!['verified','rejected'].includes(input.status))return json({error:'Invalid review'},400);
 const r=await env.DB.prepare("UPDATE product_analysis SET review_status=?,reviewed_by=? WHERE product_id=? AND product_revision=? AND evidence_hash=? AND policy_version=? AND review_status='draft'").bind(input.status,staff.id,...key).run();
 return r.meta.changes===1?json({status:input.status}):json({error:'Review conflict'},409);
 }
 return json({error:'Method not allowed'},405);
}
