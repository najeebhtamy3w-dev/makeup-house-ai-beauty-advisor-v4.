const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function tokenHash(token){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function handleSessions(request,env,staff,url){
 if(url.pathname==='/v1/session'&&request.method==='DELETE'){
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];
 if(!token)return json({error:'Unauthorized'},401);
 await env.DB.prepare('UPDATE sessions SET revoked=1 WHERE token_hash=? AND staff_id=?').bind(await tokenHash(token),staff.id).run();
 return new Response(null,{status:204});
 }
 if(url.pathname==='/v1/session'&&request.method==='GET')return json({id:staff.id,role:staff.role});
 const match=url.pathname.match(/^\/v1\/staff\/([A-Za-z0-9_-]{1,80})\/sessions$/);
 if(!match)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method==='DELETE'){
 await env.DB.prepare('UPDATE sessions SET revoked=1 WHERE staff_id=?').bind(match[1]).run();
 return new Response(null,{status:204});
 }
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 const expiresAt=Date.now()+8*60*60*1000;
 const result=await env.DB.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) SELECT ?,id,? FROM staff WHERE id=? AND active=1').bind(await tokenHash(token),expiresAt,match[1]).run();
 if(result.meta.changes!==1)return json({error:'Staff not found'},404);
 return json({token,expiresAt},201);
}
