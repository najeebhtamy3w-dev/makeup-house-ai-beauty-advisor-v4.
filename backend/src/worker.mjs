import {handlePureBaseline} from './pure-gpt-baseline.mjs';
import {handleDevTestAccess} from './dev-test-access.mjs';
import {previewStorageBuildState} from './preview-storage-build-state.mjs';
import {withDirectChanges} from './d1-direct-changes.mjs';
import {handleKnowledgeSync} from './knowledge-sync.mjs';
import {handleCustomerErasure} from './customer-erasure.mjs';
import {handleAIRoutines} from './ai-routines.mjs';
import {handleCustomerMemory} from './customer-memory.mjs';
import {handleVision} from './vision.mjs';
import {handlePasswordAuth} from './password-auth.mjs';
import {handleRoutines} from './routines.mjs';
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
import {handleOutbox} from './outbox.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
export default {async fetch(request,env){
 try{
 const url=new URL(request.url);
 if(url.pathname==='/health'&&request.method==='GET')return json({status:'ok',version:'4.0-dev'});
 env={...env,AI_RUNTIME_ORIGIN:url.origin,DB:withDirectChanges(env.DB)};
 const publicAuth=await handlePasswordAuth(request,env,url);if(publicAuth)return publicAuth;
 const bootstrap=await handleBootstrap(request,env,url);if(bootstrap)return bootstrap;
 const staff=await authenticate(request,env.DB);
 if(!staff)return json({error:'Unauthorized'},401);
 const devAccess=await handleDevTestAccess(request,env,staff,url);if(devAccess)return devAccess;
 const accountAuth=await handlePasswordAuth(request,env,url,staff);if(accountAuth)return accountAuth;
 const syncResponse=await handleKnowledgeSync(request,env,staff,url);if(syncResponse)return syncResponse;
 const budgetStatus=await handleBudgetStatus(request,env,staff,url);if(budgetStatus)return budgetStatus;
 if(url.pathname==='/v1/runtime/storage-details'){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 return json({imageBindingPresent:!!env.IMAGES,imageBindingMethods:{get:typeof env.IMAGES?.get==='function',put:typeof env.IMAGES?.put==='function',head:typeof env.IMAGES?.head==='function',delete:typeof env.IMAGES?.delete==='function'},buildInspection:previewStorageBuildState});
 }
 if(url.pathname==='/v1/runtime/storage'&&request.method==='GET'){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 let database=false,images=false;
 try{const row=await env.DB.prepare('SELECT 1 AS ok').first();database=row?.ok===1;}catch{}
 try{if(env.IMAGES){await env.IMAGES.head('__runtime_probe__/nonexistent');images=true;}}catch{}
 return json({database,images},database&&images?200:503);
 }
 if(url.pathname==='/v1/runtime/ai'&&request.method==='GET'){if(staff.role!=='manager')return json({error:'Forbidden'},403);return json(cloudReadiness(env));}
 const memoryResponse=await handleCustomerMemory(request,env,staff,url);if(memoryResponse)return memoryResponse;
 const visionResponse=await handleVision(request,env,staff,url);if(visionResponse)return visionResponse;
 const aiRoutineResponse=await handleAIRoutines(request,env,staff,url);if(aiRoutineResponse)return aiRoutineResponse;
 const routineResponse=await handleRoutines(request,env,staff,url);if(routineResponse)return routineResponse;
 const inventoryResponse=await handleInventory(request,env,staff,url);if(inventoryResponse)return inventoryResponse;
 const ingredientImport=await handleIngredientImport(request,env,staff,url);if(ingredientImport)return ingredientImport;
 const ingredientAdmin=await handleIngredientAdmin(request,env,staff,url);if(ingredientAdmin)return ingredientAdmin;
 const consultationResponse=await handleConsultations(request,env,staff,url);if(consultationResponse)return consultationResponse;
 const erasureResponse=await handleCustomerErasure(request,env,staff,url);if(erasureResponse)return erasureResponse;
 const customerResponse=await handleCustomers(request,env,staff,url);if(customerResponse)return customerResponse;
 const sessionResponse=await handleSessions(request,env,staff,url);if(sessionResponse)return sessionResponse;
 const staffResponse=await handleStaff(request,env,staff,url);if(staffResponse)return staffResponse;
 const evidenceResponse=await handleEvidence(request,env,staff,url);if(evidenceResponse)return evidenceResponse;
 const analysisResponse=await handleAnalysisReview(request,env,staff,url);if(analysisResponse)return analysisResponse;
 const generationResponse=await handleAnalysisGenerate(request,env,staff,url);if(generationResponse)return generationResponse;
 const researchResponse=await handleResearch(request,env,staff,url);if(researchResponse)return researchResponse;
 const ingredientResponse=await handleIngredientResearch(request,env,staff,url);if(ingredientResponse)return ingredientResponse;
 if(url.pathname==='/v1/advisor'&&request.method==='POST'){const baseline=await handlePureBaseline(request,env,staff);return baseline??await handleAdvisor(request,env,staff);}
 const imageResponse=await handleImages(request,env,staff,url);if(imageResponse)return imageResponse;
 const importResponse=await handleProductImport(request,env,staff,url);if(importResponse)return importResponse;
 const productResponse=await handleProducts(request,env,staff,url);if(productResponse)return productResponse;
 if(url.pathname==='/v1/products'&&request.method==='GET'){
 const q=(url.searchParams.get('q')??'').trim();
 if(!q||q.length>120)return json({error:'Invalid query'},400);
 const rows=await env.DB.prepare("SELECT id,name,brand,variant,barcode,revision,review_status FROM products WHERE (review_status='verified' OR ?='manager') AND (barcode=? OR instr(lower(name),lower(?))>0 OR instr(lower(coalesce(brand,'')),lower(?))>0 OR instr(lower(coalesce(variant,'')),lower(?))>0) ORDER BY CASE WHEN barcode=? THEN 0 ELSE 1 END,name,id LIMIT 30").bind(staff.role,q,q,q,q,q).all();
 return json({products:rows.results});
 }
 const outboxResponse=await handleOutbox(request,env,staff,url);if(outboxResponse)return outboxResponse;
 return json({error:'Not found'},404);
 }catch{return json({error:'Internal error'},500)}
}};
