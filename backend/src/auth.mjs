export async function authenticate(request,db,now=Date.now()){
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];
 if(!token)return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 return await db.prepare('SELECT staff.id,staff.role FROM sessions JOIN staff ON staff.id=sessions.staff_id WHERE token_hash=? AND expires_at>? AND revoked=0 AND staff.active=1').bind(hash,now).first();
}
