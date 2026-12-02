const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
// Ownership applies even to managers. Customer consultations additionally require current consent.
const scope="c.staff_id=? AND (c.customer_id IS NULL OR (?='manager' AND EXISTS(SELECT 1 FROM customers u WHERE u.id=c.customer_id AND u.cloud_ai_consent=1)))";
export async function handleConsultations(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/consultations(?:\/([A-Za-z0-9_-]{1,80}))?$/);
 if(!match)return null;
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const cursor=url.searchParams.get('before');
 if(cursor!==null&&(!/^[1-9][0-9]{0,14}$/.test(cursor)||!Number.isSafeInteger(Number(cursor))))return json({error:'Invalid cursor'},400);
 const before=cursor===null?Number.MAX_SAFE_INTEGER:Number(cursor);
 if(!match[1]){
 const rows=await env.DB.prepare(`SELECT c.rowid AS cursor,c.id,c.customer_id,c.created_at FROM consultations c WHERE ${scope} AND c.rowid<? ORDER BY c.rowid DESC LIMIT 30`).bind(staff.id,staff.role,before).all();
 const consultations=rows.results.map(({cursor,...row})=>row);
 return json({consultations,nextCursor:rows.results.length===30?String(rows.results.at(-1).cursor):null});
 }
 const consultation=await env.DB.prepare(`SELECT c.id,c.customer_id,c.product_ids_json,c.created_at FROM consultations c WHERE c.id=? AND ${scope}`).bind(match[1],staff.id,staff.role).first();
 if(!consultation)return json({error:'Consultation not found'},404);
 const rows=await env.DB.prepare(`SELECT m.rowid AS cursor,m.id,m.role,m.body,m.created_at FROM messages m JOIN consultations c ON c.id=m.consultation_id WHERE c.id=? AND ${scope} AND m.rowid<? ORDER BY m.rowid DESC LIMIT 100`).bind(match[1],staff.id,staff.role,before).all();
 // A second authorization check prevents returning a completed read after observed withdrawal.
 const authorized=await env.DB.prepare(`SELECT c.id FROM consultations c WHERE c.id=? AND ${scope}`).bind(match[1],staff.id,staff.role).first();
 if(!authorized)return json({error:'Consultation not found'},404);
 return json({consultation,messages:rows.results.map(({cursor,...row})=>row).reverse(),nextCursor:rows.results.length===100?String(rows.results.at(-1).cursor):null});
}
