import {previewFeatureBuildState} from './preview-feature-build-state.mjs';
import {previewAuthBuildState} from './preview-auth-build-state.mjs';
import {previewSetupAvailable,verifyPreviewSetupCode} from './setup-proof.mjs';
import {tokenHash} from './sessions.mjs';
import {normalizeUsername,validPassword,hashPassword,verifyPassword,randomHex,recoveryHash,safeEqual} from './password-crypto.mjs';
const SESSION_MS=8*60*60*1000,ABSOLUTE_MS=7*24*60*60*1000,WINDOW_MS=15*60*1000;
const publicPaths=new Set(['/v1/auth/status','/v1/auth/login','/v1/auth/setup','/v1/auth/recover']);
const protectedPaths=new Set(['/v1/auth/refresh','/v1/auth/change-password']);
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;const decoder=new TextDecoder();let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
function exact(input,keys){return !!input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===keys.length&&Object.keys(input).every(k=>keys.includes(k));}
async function rate(db,request,scope,username,now){
 const ip=request.headers.get('CF-Connecting-IP')??'unknown',bucket=Math.floor(now/WINDOW_MS),expiry=(bucket+1)*WINDOW_MS;
 const consume=async(key,max)=>{const hash=await tokenHash('auth-rate-v1:'+key);const result=await db.prepare('INSERT INTO auth_rate_limits(bucket_key,bucket,attempts,expires_at) VALUES(?,?,1,?) ON CONFLICT(bucket_key,bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<?').bind(hash,bucket,expiry,max).run();return result.meta.changes===1;};
 await db.prepare('DELETE FROM auth_rate_limits WHERE expires_at<?').bind(now).run();
 if(!await consume(scope+':ip:'+ip,30))return false;
 return username==null||await consume(scope+':account:'+username,scope==='refresh'?30:5);
}
async function clearAccountRate(db,scope,username,now){await db.prepare('DELETE FROM auth_rate_limits WHERE bucket_key=? AND bucket=?').bind(await tokenHash('auth-rate-v1:'+scope+':account:'+username),Math.floor(now/WINDOW_MS)).run();}
const throttled=now=>json({error:'Too many authentication attempts'},429,{'Retry-After':String(Math.ceil((WINDOW_MS-now%WINDOW_MS)/1000))});
async function credential(db,username){return db.prepare('SELECT c.*,s.role,s.active FROM auth_credentials c JOIN staff s ON s.id=c.staff_id WHERE c.username=?').bind(username).first();}
async function sessionMaterial(now,startedAt=now){const token=randomHex(),expiresAt=Math.min(now+SESSION_MS,startedAt+ABSOLUTE_MS);return {token,hash:await tokenHash(token),expiresAt,startedAt};}
function responseSession(session,staff,extra={}){return {token:session.token,expiresAt:session.expiresAt,staff:{id:staff.staff_id??staff.id,role:staff.role,username:staff.username},...extra};}
function audit(db,staffId,action,entityId,guard,args){return db.prepare(`INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE ${guard}`).bind(crypto.randomUUID(),staffId,action,entityId,...args);}
async function replacePassword(db,record,password,now,action,{recoveryExpected=null,issueSession=true}={}){
 const derived=await hashPassword(password),nonce=crypto.randomUUID(),recoveryCode=randomHex(),recovery=await recoveryHash(recoveryCode),session=issueSession?await sessionMaterial(now):null;
 const condition=recoveryExpected===null?'':' AND recovery_hash=?';
 const args=[derived.password_hash,derived.password_salt,recovery,nonce,record.staff_id,record.revision,record.password_hash,...(recoveryExpected===null?[]:[recoveryExpected])];
 const guard='EXISTS(SELECT 1 FROM auth_credentials c JOIN staff s ON s.id=c.staff_id WHERE c.staff_id=? AND c.write_nonce=? AND s.active=1)',guardArgs=[record.staff_id,nonce];
 const statements=[db.prepare(`UPDATE auth_credentials SET password_hash=?,password_salt=?,algorithm='scrypt-v1',recovery_hash=?,write_nonce=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE staff_id=? AND revision=? AND password_hash=?${condition} AND EXISTS(SELECT 1 FROM staff WHERE id=auth_credentials.staff_id AND active=1)`).bind(...args),db.prepare(`UPDATE sessions SET revoked=1 WHERE staff_id=? AND ${guard}`).bind(record.staff_id,...guardArgs)];
 if(session)statements.push(db.prepare(`INSERT INTO sessions(token_hash,staff_id,expires_at,started_at) SELECT ?,?,?,? WHERE ${guard}`).bind(session.hash,record.staff_id,session.expiresAt,session.startedAt,...guardArgs));
 statements.push(audit(db,record.staff_id,action,record.staff_id,guard,guardArgs));
 const result=await db.batch(statements);if(result[0].meta.changes!==1)return null;
 return {session,recoveryCode};
}
export async function handlePasswordAuth(request,env,url,staff=null,now=Date.now()){
 const admin=url.pathname.match(/^\/v1\/staff\/([A-Za-z0-9_-]{1,80})\/credentials$/);
 const isPublic=publicPaths.has(url.pathname);
 if(!isPublic&&!protectedPaths.has(url.pathname)&&!admin)return null;
 if(!isPublic&&!staff)return null;
 if(admin&&staff.role!=='manager')return json({error:'Forbidden'},403);
 const db=env.DB;
 try{
 if(url.pathname==='/v1/auth/status'){
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 if(!await rate(db,request,'status',null,now))return throttled(now);
 const row=await db.prepare('SELECT (SELECT COUNT(*) FROM auth_credentials) AS credentials,(SELECT COUNT(*) FROM auth_setup_claim) AS claimed,(SELECT COUNT(*) FROM staff WHERE role=\'manager\') AS managers,(SELECT COUNT(*) FROM staff WHERE role=\'manager\' AND active=1) AS activeManagers').first();
 const setupRequired=row.credentials===0&&row.claimed===0;
 return json({passwordLogin:true,migration:previewAuthBuildState,featureMigrations:previewFeatureBuildState,setupRequired,bootstrapAvailable:setupRequired&&(/^[a-f0-9]{64}$/.test(env.BOOTSTRAP_TOKEN??'')||previewSetupAvailable(url,now))&&(row.managers===0||row.managers===1&&row.activeManagers===1)});
 }
 if(request.method!==(admin?'PUT':'POST'))return json({error:'Method not allowed'},405);
 const input=await read(request);
 if(url.pathname==='/v1/auth/setup'){
 if(!await rate(db,request,'setup',null,now))return throttled(now);
 const secret=env.BOOTSTRAP_TOKEN,supplied=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 const configured=typeof secret==='string'&&/^[a-f0-9]{64}$/.test(secret);
 if(!configured&&!previewSetupAvailable(url,now))return json({error:'Owner bootstrap unavailable'},503);
 const proof=supplied&&(configured&&safeEqual(await tokenHash(supplied),await tokenHash(secret))||await verifyPreviewSetupCode(supplied,url,now));
 if(!proof)return json({error:'Unauthorized'},401);
 if(!exact(input,['username','password'])||!normalizeUsername(input.username)||!validPassword(input.password))return json({error:'Invalid account fields'},400);
 const existing=await db.prepare('SELECT id,active FROM staff WHERE role=\'manager\' ORDER BY id LIMIT 2').all();
 if(existing.results.length>1||existing.results.length===1&&existing.results[0].active!==1)return json({error:'Existing manager requires account recovery'},409);
 const username=normalizeUsername(input.username),id=existing.results[0]?.id??crypto.randomUUID(),claim=crypto.randomUUID(),derived=await hashPassword(input.password),session=await sessionMaterial(now),recoveryCode=randomHex();
 const guard='EXISTS(SELECT 1 FROM auth_setup_claim WHERE singleton=1 AND claim_id=?)';
 const managerState=existing.results.length?"(SELECT COUNT(*) FROM staff WHERE role='manager')=1 AND EXISTS(SELECT 1 FROM staff WHERE id=? AND role='manager' AND active=1)":"NOT EXISTS(SELECT 1 FROM staff WHERE role='manager')";
 const statements=[db.prepare(`INSERT INTO auth_setup_claim(singleton,claim_id) SELECT 1,? WHERE NOT EXISTS(SELECT 1 FROM auth_setup_claim) AND NOT EXISTS(SELECT 1 FROM auth_credentials) AND ${managerState}`).bind(claim,...(existing.results.length?[id]:[]))];
 if(!existing.results.length)statements.push(db.prepare(`INSERT INTO staff(id,role,active) SELECT ?,'manager',1 WHERE ${guard} AND NOT EXISTS(SELECT 1 FROM staff WHERE role='manager')`).bind(id,claim));
 statements.push(db.prepare(`INSERT INTO auth_credentials(staff_id,username,password_hash,password_salt,algorithm,recovery_hash,write_nonce) SELECT ?,?,?,?,?,?,? WHERE ${guard} AND EXISTS(SELECT 1 FROM staff WHERE id=? AND role='manager' AND active=1) AND NOT EXISTS(SELECT 1 FROM auth_credentials)`).bind(id,username,derived.password_hash,derived.password_salt,derived.algorithm,await recoveryHash(recoveryCode),claim,claim,id));
 const authorized='EXISTS(SELECT 1 FROM auth_credentials WHERE staff_id=? AND write_nonce=?)',authorizedArgs=[id,claim];
 statements.push(db.prepare(`UPDATE sessions SET revoked=1 WHERE staff_id=? AND ${authorized}`).bind(id,...authorizedArgs),db.prepare(`INSERT INTO sessions(token_hash,staff_id,expires_at,started_at) SELECT ?,?,?,? WHERE ${authorized}`).bind(session.hash,id,session.expiresAt,session.startedAt,...authorizedArgs),audit(db,id,'password_manager_setup',id,authorized,authorizedArgs));
 const result=await db.batch(statements);
 if(result[0].meta.changes!==1||result.at(-2).meta.changes!==1)return json({error:'Setup already completed or state changed'},409);
 return json(responseSession(session,{id,role:'manager',username},{recoveryCode}),201);
 }
 if(url.pathname==='/v1/auth/login'){
 const username=normalizeUsername(input?.username);
 if(!await rate(db,request,'login',username??'invalid',now))return throttled(now);
 if(!exact(input,['username','password'])||!username||!validPassword(input.password))return json({error:'Invalid account fields'},400);
 const record=await credential(db,username),valid=await verifyPassword(input.password,record);
 if(!record||!valid||record.active!==1)return json({error:'Invalid username or password'},401);
 const session=await sessionMaterial(now),guard='EXISTS(SELECT 1 FROM auth_credentials c JOIN staff s ON s.id=c.staff_id WHERE c.staff_id=? AND c.revision=? AND c.password_hash=? AND s.active=1)',guardArgs=[record.staff_id,record.revision,record.password_hash];
 const result=await db.batch([db.prepare(`INSERT INTO sessions(token_hash,staff_id,expires_at,started_at) SELECT ?,?,?,? WHERE ${guard}`).bind(session.hash,record.staff_id,session.expiresAt,session.startedAt,...guardArgs),audit(db,record.staff_id,'password_login',record.staff_id,'EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)',[session.hash])]);
 if(result[0].meta.changes!==1)return json({error:'Authentication state changed'},401);
 await clearAccountRate(db,'login',username,now);return json(responseSession(session,record));
 }
 if(url.pathname==='/v1/auth/recover'){
 const username=normalizeUsername(input?.username);
 if(!await rate(db,request,'recover',username??'invalid',now))return throttled(now);
 if(!exact(input,['username','recoveryCode','newPassword'])||!username||typeof input.recoveryCode!=='string'||! /^[a-fA-F0-9]{64}$/.test(input.recoveryCode)||!validPassword(input.newPassword))return json({error:'Invalid recovery fields'},400);
 const record=await credential(db,username),expected=await recoveryHash(input.recoveryCode);
 if(!record||record.active!==1||!safeEqual(record.recovery_hash??'0'.repeat(64),expected))return json({error:'Invalid recovery credentials'},401);
 const changed=await replacePassword(db,record,input.newPassword,now,'account_recovered',{recoveryExpected:expected});
 if(!changed)return json({error:'Recovery already used or state changed'},401);
 await clearAccountRate(db,'recover',username,now);return json(responseSession(changed.session,record,{recoveryCode:changed.recoveryCode}));
 }
 if(url.pathname==='/v1/auth/refresh'){
 if(!exact(input,[]))return json({error:'Invalid refresh'},400);
 if(!await rate(db,request,'refresh',staff.id,now))return throttled(now);
 const oldToken=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];if(!oldToken)return json({error:'Unauthorized'},401);
 const oldHash=await tokenHash(oldToken),old=await db.prepare('SELECT x.started_at,c.username FROM sessions x JOIN auth_credentials c ON c.staff_id=x.staff_id WHERE x.token_hash=? AND x.staff_id=? AND x.revoked=0 AND x.expires_at>?').bind(oldHash,staff.id,now).first();
 if(!old||!Number.isSafeInteger(old.started_at)||old.started_at+ABSOLUTE_MS<=now)return json({error:'Sign in again'},401);
 const session=await sessionMaterial(now,old.started_at),guard='EXISTS(SELECT 1 FROM sessions x JOIN staff s ON s.id=x.staff_id WHERE x.token_hash=? AND x.staff_id=? AND x.revoked=0 AND x.expires_at>? AND s.active=1)',args=[oldHash,staff.id,now];
 const result=await db.batch([db.prepare(`INSERT INTO sessions(token_hash,staff_id,expires_at,started_at) SELECT ?,?,?,? WHERE ${guard}`).bind(session.hash,staff.id,session.expiresAt,session.startedAt,...args),db.prepare('UPDATE sessions SET revoked=1 WHERE token_hash=? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)').bind(oldHash,session.hash),audit(db,staff.id,'session_refreshed',staff.id,'EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)',[session.hash])]);
 return result[0].meta.changes===1?json(responseSession(session,{...staff,username:old.username})):json({error:'Session changed'},401);
 }
 const actor=await db.prepare('SELECT c.*,s.role,s.active FROM auth_credentials c JOIN staff s ON s.id=c.staff_id WHERE c.staff_id=?').bind(staff.id).first();
 if(!await rate(db,request,admin?'credential-admin':'password-change',staff.id,now))return throttled(now);
 if(admin){
 if(!exact(input,['username','password','managerPassword'])||!normalizeUsername(input.username)||!validPassword(input.password)||!validPassword(input.managerPassword))return json({error:'Invalid credential fields'},400);
 if(!actor||!await verifyPassword(input.managerPassword,actor)||actor.active!==1)return json({error:'Step-up authentication failed'},401);
 const target=await db.prepare("SELECT id FROM staff WHERE id=? AND role='employee' AND active=1").bind(admin[1]).first();if(!target)return json({error:'Active employee required'},404);
 const username=normalizeUsername(input.username);
 const duplicate=await db.prepare('SELECT staff_id FROM auth_credentials WHERE username=? AND staff_id<>?').bind(username,target.id).first();if(duplicate)return json({error:'Username unavailable'},409);
 const derived=await hashPassword(input.password),nonce=crypto.randomUUID();
 const managerGuard='EXISTS(SELECT 1 FROM auth_credentials c JOIN staff s ON s.id=c.staff_id WHERE c.staff_id=? AND c.revision=? AND c.password_hash=? AND s.active=1 AND s.role=\'manager\')',args=[staff.id,actor.revision,actor.password_hash];
 const result=await db.batch([db.prepare(`INSERT INTO auth_credentials(staff_id,username,password_hash,password_salt,algorithm,recovery_hash,write_nonce) SELECT ?,?,?,?,?,NULL,? WHERE ${managerGuard} AND EXISTS(SELECT 1 FROM staff WHERE id=? AND role='employee' AND active=1) ON CONFLICT(staff_id) DO UPDATE SET username=excluded.username,password_hash=excluded.password_hash,password_salt=excluded.password_salt,algorithm=excluded.algorithm,recovery_hash=NULL,revision=auth_credentials.revision+1,write_nonce=excluded.write_nonce,updated_at=CURRENT_TIMESTAMP`).bind(target.id,username,derived.password_hash,derived.password_salt,derived.algorithm,nonce,...args,target.id),db.prepare('UPDATE sessions SET revoked=1 WHERE staff_id=? AND EXISTS(SELECT 1 FROM auth_credentials WHERE staff_id=? AND write_nonce=?)').bind(target.id,target.id,nonce),audit(db,staff.id,'employee_credentials_changed',target.id,'EXISTS(SELECT 1 FROM auth_credentials WHERE staff_id=? AND write_nonce=?)',[target.id,nonce])]);
 return result[0].meta.changes===1?json({id:target.id,username}):json({error:'Credential state changed'},409);
 }
 if(!exact(input,['currentPassword','newPassword'])||!validPassword(input.currentPassword)||!validPassword(input.newPassword))return json({error:'Invalid password fields'},400);
 if(!actor||actor.active!==1||!await verifyPassword(input.currentPassword,actor))return json({error:'Current password invalid'},401);
 const changed=await replacePassword(db,actor,input.newPassword,now,'password_changed');
 return changed?json(responseSession(changed.session,actor,{recoveryCode:changed.recoveryCode})):json({error:'Credential state changed'},409);
 }catch(error){if(String(error?.message).includes('UNIQUE constraint failed: auth_credentials.username'))return json({error:'Username unavailable'},409);return json({error:error?.message==='AUTH_KDF_BUSY'?'Authentication busy; retry shortly':'Authentication unavailable; verify server configuration',...(url.pathname==='/v1/auth/status'?{migration:previewAuthBuildState,featureMigrations:previewFeatureBuildState}:{})},503,{'Retry-After':'2'});}
}
