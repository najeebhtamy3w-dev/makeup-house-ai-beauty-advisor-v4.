const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function handleStaff(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/staff(?:\/([A-Za-z0-9_-]{1,80}))?$/);
 if(!match)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(!match[1]&&request.method==='GET'){
 const rows=await env.DB.prepare('SELECT id,role,active FROM staff ORDER BY id LIMIT 200').all();
 return json({staff:rows.results});
 }
 if(!match[1]&&request.method==='POST'){
 const id=crypto.randomUUID();
 await env.DB.batch([
 env.DB.prepare("INSERT INTO staff(id,role,active) VALUES(?,'employee',1)").bind(id),
 env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES(?,?,'staff_created',?)").bind(crypto.randomUUID(),staff.id,id)
 ]);
 return json({id,role:'employee'},201);
 }
 if(match[1]&&request.method==='DELETE'){
 const id=match[1];
 const results=await env.DB.batch([
 env.DB.prepare("UPDATE staff SET active=0 WHERE id=? AND role='employee' AND active=1").bind(id),
 env.DB.prepare("UPDATE sessions SET revoked=1 WHERE staff_id=? AND EXISTS(SELECT 1 FROM staff WHERE id=? AND role='employee' AND active=0)").bind(id,id)
 ]);
 if(results[0].meta.changes!==1)return json({error:'Active employee not found'},404);
 return new Response(null,{status:204});
 }
 return json({error:'Method not allowed'},405);
}
