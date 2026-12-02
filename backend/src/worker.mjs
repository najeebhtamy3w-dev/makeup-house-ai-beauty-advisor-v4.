import {handleInventory} from './inventory.mjs';
import {handleBudgetStatus} from './budget-status.mjs';
import {handleConsultations} from './consultations.mjs';
import {handleBootstrap} from './bootstrap.mjs';
import {handleCustomers} from './customers.mjs';
import {handleProductImport} from './product-import.mjs';
import {handleIngredientImport} from './ingredient-import.mjs';
import {handleIngredientAdmin} from './ingredient-admin.mjs';
import {cloudReadiness} from './cloud-readiness.mjs';
import {handleIngredientResearch} from './ingredients-research.mjs';
import {handleResearch} from './research.mjs';
import {handleAnalysisGenerate} from './analysis-generate.mjs';
import {handleAnalysisReview} from './analysis-review.mjs';
import {handleProducts} from './products.mjs';
import {handleEvidence} from './evidence-admin.mjs';
import {handleStaff} from './staff.mjs';
import {handleSessions} from './sessions.mjs';
import {handleAdvisor} from './advisor.mjs';
import {handleImages} from './images.mjs';
import {authenticate} from './auth.mjs';
import {whatsappLink,nextOutboxStatus} from './whatsapp.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
export default {async fetch(request,env){
 try{
 const url=new URL(request.url);
 if(url.pathname==='/health'&&request.method==='GET')return json({status:'ok',version:'4.0-dev'});
 const bootstrap=await handleBootstrap(request,env,url);if(bootstrap)return bootstrap;
 const staff=await authenticate(request,env.DB);
 if(!staff)return json({error:'Unauthorized'},401);
 const budgetStatus=await handleBudgetStatus(request,env,staff,url);if(budgetStatus)return budgetStatus;
 if(url.pathname==='/v1/runtime/storage'&&request.method==='GET'){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 let database=false,images=false;
 try{const row=await env.DB.prepare('SELECT 1 AS ok').first();database=row?.ok===1;}catch{}
 try{if(env.IMAGES){await env.IMAGES.head('__runtime_probe__/nonexistent');images=true;}}catch{}
 return json({database,images},database&&images?200:503);
 }
 if(url.pathname==='/v1/runtime/ai'&&request.method==='GET'){if(staff.role!=='manager')return json({error:'Forbidden'},403);return json(cloudReadiness(env));}
 const inventoryResponse=await handleInventory(request,env,staff,url);if(inventoryResponse)return inventoryResponse;
 const ingredientImport=await handleIngredientImport(request,env,staff,url);if(ingredientImport)return ingredientImport;
 const ingredientAdmin=await handleIngredientAdmin(request,env,staff,url);if(ingredientAdmin)return ingredientAdmin;
 const consultationResponse=await handleConsultations(request,env,staff,url);if(consultationResponse)return consultationResponse;
 const customerResponse=await handleCustomers(request,env,staff,url);if(customerResponse)return customerResponse;
 const sessionResponse=await handleSessions(request,env,staff,url);if(sessionResponse)return sessionResponse;
 const staffResponse=await handleStaff(request,env,staff,url);if(staffResponse)return staffResponse;
 const evidenceResponse=await handleEvidence(request,env,staff,url);if(evidenceResponse)return evidenceResponse;
 const analysisResponse=await handleAnalysisReview(request,env,staff,url);if(analysisResponse)return analysisResponse;
 const generationResponse=await handleAnalysisGenerate(request,env,staff,url);if(generationResponse)return generationResponse;
 const researchResponse=await handleResearch(request,env,staff,url);if(researchResponse)return researchResponse;
 const ingredientResponse=await handleIngredientResearch(request,env,staff,url);if(ingredientResponse)return ingredientResponse;
 if(url.pathname==='/v1/advisor'&&request.method==='POST')return await handleAdvisor(request,env,staff);
 const imageResponse=await handleImages(request,env,staff,url);if(imageResponse)return imageResponse;
 const importResponse=await handleProductImport(request,env,staff,url);if(importResponse)return importResponse;
 const productResponse=await handleProducts(request,env,staff,url);if(productResponse)return productResponse;
 if(url.pathname==='/v1/products'&&request.method==='GET'){
 const q=(url.searchParams.get('q')??'').trim();
 if(!q||q.length>120)return json({error:'Invalid query'},400);
 const rows=await env.DB.prepare("SELECT id,name,brand,variant,barcode,revision FROM products WHERE review_status='verified' AND (barcode=? OR instr(lower(name),lower(?))>0 OR instr(lower(coalesce(brand,'')),lower(?))>0 OR instr(lower(coalesce(variant,'')),lower(?))>0) ORDER BY CASE WHEN barcode=? THEN 0 ELSE 1 END,name,id LIMIT 30").bind(q,q,q,q,q).all();
 return json({products:rows.results});
 }
 if(url.pathname==='/v1/outbox'&&request.method==='GET'){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const rows=await env.DB.prepare("SELECT outbox.id,outbox.body,outbox.status,outbox.due_at,customers.name FROM outbox JOIN customers ON customers.id=outbox.customer_id WHERE customers.contact_consent=1 AND outbox.status IN ('pending','approved','opened') AND (due_at IS NULL OR due_at<=CURRENT_TIMESTAMP) ORDER BY outbox.created_at LIMIT 100").all();
 return json({messages:rows.results});
 }
 const match=url.pathname.match(/^\/v1\/outbox\/([A-Za-z0-9_-]{1,80})$/);
 if(match&&request.method==='POST'){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(Number(request.headers.get('Content-Length')??0)>4096)return json({error:'Too large'},413);
 const raw=await request.text();if(raw.length>4096)return json({error:'Too large'},413);
 let action;try{action=JSON.parse(raw).action}catch{return json({error:'Invalid JSON'},400)}
 const row=await env.DB.prepare('SELECT outbox.*,customers.phone,customers.contact_consent FROM outbox JOIN customers ON customers.id=outbox.customer_id WHERE outbox.id=?').bind(match[1]).first();
 if(!row)return json({error:'Not found'},404);
 let next;try{next=nextOutboxStatus(row.status,action,staff.role,row.contact_consent===1)}catch{return json({error:'Transition denied'},409)}
 const link=next==='opened'?whatsappLink(row.phone,row.body):undefined;
 const result=await env.DB.prepare('UPDATE outbox SET status=? WHERE id=? AND status=? AND EXISTS(SELECT 1 FROM customers WHERE id=outbox.customer_id AND contact_consent=1)').bind(next,row.id,row.status).run();
 if(result.meta.changes!==1)return json({error:'Conflict'},409);
 return json({status:next,link});
 }
 return json({error:'Not found'},404);
 }catch{return json({error:'Internal error'},500)}
}};
