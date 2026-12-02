import {tokenHash} from './sessions.mjs';
const json=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
// Provision the first manager only. Never bypass or reactivate an existing manager.
export async function handleBootstrap(request,env,url){
 if(url.pathname!=='/v1/auth/bootstrap')return null;
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(typeof env.BOOTSTRAP_TOKEN!=='string'||!/^([a-f0-9]{64})$/.test(env.BOOTSTRAP_TOKEN))return json({error:'Bootstrap unavailable'},503);
 const supplied=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!supplied)return json({error:'Unauthorized'},401);
 const actual=await tokenHash(supplied),expected=await tokenHash(env.BOOTSTRAP_TOKEN);
 let different=0;for(let i=0;i<expected.length;i++)different|=actual.charCodeAt(i)^expected.charCodeAt(i);
 if(different)return json({error:'Unauthorized'},401);
 const id=crypto.randomUUID();
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 const expiresAt=Date.now()+8*60*60*1000;
 // D1 batch is transactional. The conditional INSERT itself serializes competing callers.
 const result=await env.DB.batch([
 env.DB.prepare("INSERT INTO staff(id,role,active) SELECT ?,'manager',1 WHERE NOT EXISTS(SELECT 1 FROM staff WHERE role='manager')").bind(id),
 env.DB.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) SELECT ?,id,? FROM staff WHERE id=?').bind(await tokenHash(token),expiresAt,id),
 env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,id,'manager_bootstrapped',id FROM staff WHERE id=?").bind(crypto.randomUUID(),id)
 ]);
 if(result[0].meta.changes!==1)return json({error:'Bootstrap already completed'},409);
 return json({id,role:'manager',token,expiresAt},201);
}
