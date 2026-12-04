import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import worker from '../src/worker.mjs';
import {randomHex,hashPassword,verifyPassword,normalizeUsername} from '../src/password-crypto.mjs';
const password=()=>randomHex(20);
async function fixture(){
 const {DB,sqlite}=sqliteFixture(),bootstrap=randomHex();
 const env={DB,BOOTSTRAP_TOKEN:bootstrap};
 const call=(path,method='POST',body,token,ip='192.0.2.1')=>worker.fetch(new Request('https://test'+path,{method,headers:{'Content-Type':'application/json','CF-Connecting-IP':ip,...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
 const setup=async(username='مدير_المحل',pass=password())=>{const response=await call('/v1/auth/setup','POST',{username,password:pass},bootstrap);assert.equal(response.status,201);return {pass,...await response.json()};};
 return {DB,sqlite,env,bootstrap,call,setup};
}
test('password KDF is salted scrypt with exact verification, without storing plaintext',async()=>{
 const pass=password(),one=await hashPassword(pass),two=await hashPassword(pass);assert.equal(one.algorithm,'scrypt-v1');assert.ok(one.password_hash!==pass);assert.ok(one.password_hash!==two.password_hash);assert.ok(await verifyPassword(pass,one));assert.equal(await verifyPassword(password(),one),false);assert.equal(normalizeUsername('  manager  '),null);assert.equal(normalizeUsername('MANAGER'),'manager');
});
test('setup requires owner secret and cannot be repeated or reactivate an inactive manager',async()=>{
 const a=await fixture();assert.equal((await a.call('/v1/auth/setup','POST',{username:'owner',password:password()})).status,401);await a.setup();assert.equal((await a.call('/v1/auth/setup','POST',{username:'attacker',password:password()},a.bootstrap)).status,409);assert.equal(a.sqlite.prepare('SELECT COUNT(*) n FROM auth_credentials').get().n,1);
 const b=await fixture();b.sqlite.exec("INSERT INTO staff VALUES('m','manager',0)");assert.equal((await b.call('/v1/auth/setup','POST',{username:'owner',password:password()},b.bootstrap)).status,409);
});
test('owner setup safely attaches a sole active legacy manager and revokes old sessions',async()=>{
 const {setup,sqlite}=await fixture();sqlite.exec("INSERT INTO staff VALUES('legacy','manager',1);INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES('synthetic','legacy',9999999999999)");const owner=await setup();assert.equal(owner.staff.id,'legacy');assert.equal(sqlite.prepare("SELECT revoked FROM sessions WHERE token_hash='synthetic'").get().revoked,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM staff').get().n,1);
});
test('username login issues a usable session; logout and expiry deny access',async()=>{
 const {setup,call,sqlite}=await fixture();const owner=await setup();let response=await call('/v1/auth/login','POST',{username:owner.staff.username,password:owner.pass});assert.equal(response.status,200);const session=await response.json();assert.equal(session.staff.role,'manager');assert.equal(session.recoveryCode,undefined);assert.ok(session.expiresAt>Date.now());assert.equal((await call('/v1/session','GET',undefined,session.token)).status,200);
 await call('/v1/session','DELETE',undefined,session.token);assert.equal((await call('/v1/session','GET',undefined,session.token)).status,401);sqlite.prepare('UPDATE sessions SET expires_at=0').run();assert.equal((await call('/v1/auth/refresh','POST',{},owner.token)).status,401);
});
test('unknown and wrong passwords return the same generic denial; attempts are rate limited',async()=>{
 const {setup,call}=await fixture();const owner=await setup('owner');const wrong=await call('/v1/auth/login','POST',{username:'owner',password:password()});const absent=await call('/v1/auth/login','POST',{username:'absent',password:password()});assert.equal(wrong.status,401);assert.equal(absent.status,401);assert.equal((await wrong.json()).error,(await absent.json()).error);
 for(let i=0;i<4;i++)assert.equal((await call('/v1/auth/login','POST',{username:'owner',password:password()})).status,401);
 const denied=await call('/v1/auth/login','POST',{username:'owner',password:owner.pass});assert.equal(denied.status,429);assert.ok(Number(denied.headers.get('Retry-After'))>0);
});
test('refresh rotates the token, revokes old access and preserves absolute session start',async()=>{
 const {setup,call,sqlite}=await fixture();const owner=await setup();const before=sqlite.prepare('SELECT started_at FROM sessions WHERE revoked=0').get().started_at;const response=await call('/v1/auth/refresh','POST',{},owner.token);assert.equal(response.status,200);const next=await response.json();assert.ok(next.token!==owner.token);assert.equal((await call('/v1/session','GET',undefined,owner.token)).status,401);assert.equal((await call('/v1/session','GET',undefined,next.token)).status,200);assert.equal(sqlite.prepare('SELECT started_at FROM sessions WHERE revoked=0').get().started_at,before);
 sqlite.prepare('UPDATE sessions SET started_at=? WHERE revoked=0').run(Date.now()-8*24*60*60*1000);assert.equal((await call('/v1/auth/refresh','POST',{},next.token)).status,401);
});
test('one-time recovery changes password, rotates recovery code and invalidates every prior session',async()=>{
 const {setup,call}=await fixture();const owner=await setup('owner'),newPassword=password();const response=await call('/v1/auth/recover','POST',{username:'owner',recoveryCode:owner.recoveryCode,newPassword});assert.equal(response.status,200);const recovered=await response.json();assert.ok(recovered.recoveryCode!==owner.recoveryCode);assert.equal((await call('/v1/session','GET',undefined,owner.token)).status,401);assert.equal((await call('/v1/auth/recover','POST',{username:'owner',recoveryCode:owner.recoveryCode,newPassword:password()})).status,401);assert.equal((await call('/v1/auth/login','POST',{username:'owner',password:newPassword})).status,200);
});
test('password change requires current password and replaces old sessions and recovery code',async()=>{
 const {setup,call}=await fixture();const owner=await setup('owner');assert.equal((await call('/v1/auth/change-password','POST',{currentPassword:password(),newPassword:password()},owner.token)).status,401);const newPassword=password(),response=await call('/v1/auth/change-password','POST',{currentPassword:owner.pass,newPassword},owner.token);assert.equal(response.status,200);const next=await response.json();assert.ok(next.recoveryCode!==owner.recoveryCode);assert.equal((await call('/v1/session','GET',undefined,owner.token)).status,401);assert.equal((await call('/v1/session','GET',undefined,next.token)).status,200);
});
test('manager credential assignment requires step-up, never grants manager role and invalidates employee tokens',async()=>{
 const {setup,call,sqlite}=await fixture();const owner=await setup('owner');sqlite.exec("INSERT INTO staff VALUES('employee','employee',1)");const pass=password();assert.equal((await call('/v1/staff/employee/credentials','PUT',{username:'employee',password:pass,managerPassword:password()},owner.token)).status,401);assert.equal((await call('/v1/staff/employee/credentials','PUT',{username:'employee',password:pass,managerPassword:owner.pass},owner.token)).status,200);const employee=await (await call('/v1/auth/login','POST',{username:'employee',password:pass})).json();assert.equal(employee.staff.role,'employee');assert.equal((await call('/v1/staff','GET',undefined,employee.token)).status,403);assert.equal((await call('/v1/staff/employee/credentials','PUT',{username:'employee',password:password(),managerPassword:owner.pass},employee.token)).status,403);assert.equal((await call('/v1/staff/'+owner.staff.id+'/credentials','PUT',{username:'owner',password:password(),managerPassword:owner.pass},owner.token)).status,404);
 await call('/v1/staff/employee/credentials','PUT',{username:'employee',password:password(),managerPassword:owner.pass},owner.token);assert.equal((await call('/v1/session','GET',undefined,employee.token)).status,401);
});
test('setup and password mutation are transactional if audit fails',async()=>{
 const f=await fixture();f.sqlite.exec("CREATE TRIGGER deny_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await f.call('/v1/auth/setup','POST',{username:'owner',password:password()},f.bootstrap)).status,503);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM staff').get().n,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM auth_setup_claim').get().n,0);
});
test('readiness is explicit and missing auth migration fails closed',async()=>{
 const {call,sqlite}=await fixture();const ready=await (await call('/v1/auth/status','GET')).json();assert.equal(ready.passwordLogin,true);assert.equal(ready.setupRequired,true);assert.equal(ready.bootstrapAvailable,true);sqlite.exec('DROP TABLE auth_credentials');assert.equal((await call('/v1/auth/status','GET')).status,503);
});

test('concurrent legacy bootstrap cannot consume the password setup claim without credentials',async()=>{
 const f=await fixture();let raced=false;
 f.env.DB={...f.DB,batch:async statements=>{if(!raced){raced=true;f.sqlite.exec("INSERT INTO staff VALUES('legacy-race','manager',1)");}return f.DB.batch(statements);}};
 assert.equal((await f.call('/v1/auth/setup','POST',{username:'owner',password:password()},f.bootstrap)).status,409);
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM auth_setup_claim').get().n,0);
 const setup=await f.setup();assert.equal(setup.staff.id,'legacy-race');
});

test('reopen refresh supports 30 rotations while account and IP ceilings both apply',async()=>{
 const f=await fixture();const owner=await f.setup();let token=owner.token;
 for(let i=0;i<30;i++){
  const response=await f.call('/v1/auth/refresh','POST',{},token);
  assert.equal(response.status,200);
  token=(await response.json()).token;
 }
 const accountLimit=await f.call('/v1/auth/refresh','POST',{},token,'198.51.100.1');
 assert.equal(accountLimit.status,429);
 assert.ok(Number(accountLimit.headers.get('Retry-After'))>0);
 const fresh=await fixture();const second=await fresh.setup();let secondToken=second.token;
 for(let i=0;i<30;i++){
  const response=await fresh.call('/v1/auth/refresh','POST',{},secondToken,i===29?'198.51.100.1':'192.0.2.1');
  assert.equal(response.status,200);secondToken=(await response.json()).token;
 }
 const counters=fresh.sqlite.prepare('SELECT attempts FROM auth_rate_limits ORDER BY attempts DESC').all().map(row=>row.attempts);
 assert.deepEqual(counters.slice(0,2),[30,29]);
 assert.equal((await f.call('/v1/auth/refresh','POST',{},token)).status,429);
 assert.equal((await f.call('/v1/session','GET',undefined,token)).status,200);
});

test('same-token concurrent refresh admits only one successor',async()=>{
 const f=await fixture();const owner=await f.setup();
 const responses=await Promise.all([1,2].map(()=>f.call('/v1/auth/refresh','POST',{},owner.token)));
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,401]);
 const next=(await responses.find(r=>r.status===200).json()).token;
 assert.equal((await f.call('/v1/session','GET',undefined,next)).status,200);
 assert.equal((await f.call('/v1/session','GET',undefined,owner.token)).status,401);
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM sessions WHERE revoked=0').get().n,1);
});
