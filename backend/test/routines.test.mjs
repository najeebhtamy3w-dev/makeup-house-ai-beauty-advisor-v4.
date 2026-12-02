import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleRoutines,validateRoutineInput} from '../src/routines.mjs';
const plan={title:'روتين مسودة',period:'morning',steps:[{productId:'p',productRevision:1,instructions:'تعليمات كتبها المدير للمراجعة',frequency:'مرة يوميًا للمراجعة'}],notes:'مسودة غير معتمدة',expectedRevision:0};
function fixture(){
 const {sqlite,DB}=sqliteFixture();
 sqlite.exec(`INSERT INTO staff VALUES('m','manager',1),('other','manager',1),('e','employee',1);
 INSERT INTO customers(id,name,phone,cosmetic_profile_json) VALUES('a','A','777123456','{}'),('b','B','777123457','{}');
 INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','Product','verified','["Glycerin"]'),('q','Other','verified','["Glycerin","Niacinamide"]'),('draft','Draft','draft','[]');`);
 const request=async(path='',method='GET',body,staff={id:'m',role:'manager'},env={DB})=>{const url=new URL('https://test/v1/customers/'+path);return handleRoutines(new Request(url,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),env,staff,url);};
 return {sqlite,DB,request};
}
test('routine contract is bounded, ordered, strict and rejects financial fields',()=>{
 assert.ok(validateRoutineInput(plan));
 for(const invalid of [{...plan,price:5},{...plan,steps:[]},{...plan,period:'medical'},{...plan,expectedRevision:-1},{...plan,steps:[plan.steps[0],plan.steps[0]]},{...plan,steps:[{...plan.steps[0],productRevision:0}]},{...plan,steps:[{...plan.steps[0],cost:1}]}])assert.equal(validateRoutineInput(invalid),null);
});
test('employees cannot access routine routes',async()=>{const {request}=fixture();assert.equal((await request('a/routines','GET',undefined,{id:'e',role:'employee'})).status,403);});
test('manual draft create, exact retry, detail and validation do not claim AI or scientific approval',async()=>{
 const {sqlite,request}=fixture();assert.equal((await request('a/routines/r1','PUT',plan)).status,201);
 const replay=await (await request('a/routines/r1','PUT',plan)).json();assert.equal(replay.idempotent,true);assert.equal(replay.validation.status,'requires_review');assert.equal(replay.validation.aiGenerated,false);assert.equal(replay.validation.scientificVerified,false);
 const detail=await (await request('a/routines/r1')).json();assert.deepEqual(detail.routine.plan.steps,plan.steps);assert.equal(detail.routine.origin,'manual_draft');assert.equal(detail.routine.status,'draft');assert.equal(detail.routine.scientificVerified,false);
 const result=await (await request('a/routines/r1/validation')).json();assert.equal(result.validation.currentProductsCompatibility,'not_verified');assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);
});
test('customer and manager scopes cannot be crossed',async()=>{
 const {request}=fixture();await request('a/routines/r1','PUT',plan);
 assert.equal((await request('b/routines/r1')).status,404);assert.equal((await request('a/routines/r1','GET',undefined,{id:'other',role:'manager'})).status,404);
 assert.equal((await (await request('b/routines')).json()).routines.length,0);
 assert.equal((await request('b/routines/r1','PUT',plan)).status,409);
});
test('update is optimistic, changes linked product revisions and does not duplicate audit on retries',async()=>{
 const {sqlite,request}=fixture();await request('a/routines/r1','PUT',plan);
 const update={...plan,expectedRevision:1,steps:[{...plan.steps[0],productId:'q'}]};assert.equal((await request('a/routines/r1','PUT',update)).status,200);assert.equal((await request('a/routines/r1','PUT',update)).status,200);
 assert.equal((await request('a/routines/r1','PUT',{...update,title:'different'})).status,409);
 assert.deepEqual(sqlite.prepare('SELECT product_id,product_revision FROM routine_products').all().map(row=>({...row})),[{product_id:'q',product_revision:1}]);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,2);
});
test('known exact reported sensitivity blocks writing, with no partial linked products or audit',async()=>{
 const {sqlite,request}=fixture();sqlite.exec(`UPDATE customers SET cosmetic_profile_json='{"reported_sensitivities":"Glycerin"}' WHERE id='a'`);
 const result=await request('a/routines/r1','PUT',plan);assert.equal(result.status,422);assert.equal((await result.json()).validation.problems[0].reason,'reported_sensitivity_match');
 for(const table of ['routines','routine_products','audit_events'])assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
});
test('unverified or changed product cannot create draft',async()=>{
 const {sqlite,request}=fixture();assert.equal((await request('a/routines/r1','PUT',{...plan,steps:[{...plan.steps[0],productId:'draft'}]})).status,422);
 sqlite.exec("UPDATE products SET revision=2 WHERE id='p'");assert.equal((await request('a/routines/r1','PUT',plan)).status,422);
});
test('missing ingredient data and overlapping ingredients remain explicit review gaps',async()=>{
 const {sqlite,request}=fixture();sqlite.exec("UPDATE products SET ingredients_json=NULL WHERE id='p'");const saved=await (await request('a/routines/r1','PUT',plan)).json();assert.equal(saved.validation.status,'requires_review');assert.equal(saved.validation.ingredientCoverage.incompleteLists,1);
 sqlite.exec("UPDATE products SET ingredients_json='[\"Glycerin\"]' WHERE id='p'");const both={...plan,expectedRevision:1,steps:[plan.steps[0],{...plan.steps[0],productId:'q'}]};const result=await (await request('a/routines/r1','PUT',both)).json();assert.deepEqual(result.validation.overlappingIngredients,[{name:'glycerin',productIds:['p','q']}]);assert.notEqual(result.validation.compatibility.status,'safe');
});
test('audit failure rolls back draft and product links',async()=>{
 const {sqlite,request}=fixture();sqlite.exec("CREATE TRIGGER fail_routine_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await request('a/routines/r1','PUT',plan)).status,503);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM routines').get().n,0);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM routine_products').get().n,0);
});
test('profile changes before transactional write deny stale safety validation',async()=>{
 const {sqlite,DB,request}=fixture();const env={DB:{...DB,batch:async statements=>{sqlite.exec(`UPDATE customers SET cosmetic_profile_json='{"reported_sensitivities":"Glycerin"}' WHERE id='a'`);return DB.batch(statements);}}};
 assert.equal((await request('a/routines/r1','PUT',plan,undefined,env)).status,409);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM routines').get().n,0);
});
test('retrieval revalidates latest product revision and sensitivity',async()=>{
 const {sqlite,request}=fixture();await request('a/routines/r1','PUT',plan);sqlite.exec(`UPDATE customers SET cosmetic_profile_json='{"reported_sensitivities":"Glycerin"}' WHERE id='a'`);
 const response=await (await request('a/routines/r1')).json();assert.equal(response.validation.status,'blocked');assert.equal(response.routine.scientificVerified,false);
 assert.equal((await request('a/routines/r1','PUT',plan)).status,422);
});
test('manual local drafts do not require cloud AI consent or contact consent',async()=>{
 const {request}=fixture();const response=await request('a/routines/r1','PUT',plan);assert.equal(response.status,201);assert.equal((await response.json()).validation.aiGenerated,false);
});
test('invalid stored profile fails closed',async()=>{
 const {sqlite,request}=fixture();sqlite.exec(`UPDATE customers SET cosmetic_profile_json='{"reported_sensitivities":true}' WHERE id='a'`);assert.equal((await request('a/routines/r1','PUT',plan)).status,503);
});
test('legacy records are listed honestly and not treated as validated drafts',async()=>{
 const {sqlite,request}=fixture();sqlite.prepare("INSERT INTO routines(id,customer_id,staff_id,plan_json) VALUES('legacy','a','m',?)").run(JSON.stringify(plan));
 const rows=await (await request('a/routines')).json();assert.equal(rows.routines[0].origin,'legacy_unverified');assert.equal(rows.routines[0].scientificVerified,false);assert.equal((await request('a/routines/legacy')).status,409);
});
test('missing migration, methods and pagination validation fail explicitly',async()=>{
 const {sqlite,request}=fixture();assert.equal((await request('a/routines','POST',plan)).status,405);assert.equal((await request('a/routines?before=-1')).status,400);
 sqlite.exec('ALTER TABLE routines DROP COLUMN write_token');assert.equal((await request('a/routines/r1','PUT',plan)).status,503);
});
test('profile change during read validation prevents returning a stale clear result',async()=>{
 const {sqlite,DB,request}=fixture();await request('a/routines/r1','PUT',plan);let changed=false;
 const env={DB:{...DB,prepare(sql){const statement=DB.prepare(sql);return {...statement,bind(...args){const bound=statement.bind(...args);if(sql.includes('FROM ingredient_knowledge')&&!changed){changed=true;sqlite.exec(`UPDATE customers SET cosmetic_profile_json='{"reported_sensitivities":"Glycerin"}' WHERE id='a'`);}return bound;}};}}};
 assert.equal((await request('a/routines/r1','GET',undefined,undefined,env)).status,409);
});
test('bounded pagination preserves customer and owner isolation',async()=>{
 const {sqlite,request}=fixture();const insert=sqlite.prepare("INSERT INTO routines(id,customer_id,staff_id,plan_json) VALUES(?,'a','m','{}')");for(let i=0;i<32;i++)insert.run('page'+i);
 const first=await (await request('a/routines')).json();assert.equal(first.routines.length,30);assert.ok(first.nextCursor);const next=await (await request('a/routines?before='+first.nextCursor)).json();assert.equal(next.routines.length,2);assert.equal(new Set([...first.routines,...next.routines].map(r=>r.id)).size,32);
});
