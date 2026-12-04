import {testWindowCurrent,testWindowRecord} from './provider-test-window.mjs';
export const ceilingMicro=1000000;
export function windowBlock(env,now=Date.now(),record=testWindowRecord){
 if(testWindowCurrent(env,record,now))return null;
 const expires=Date.parse(record.expiresAt);
 return Number.isFinite(expires)&&now>=expires&&testWindowCurrent(env,record,expires-1)
  ?'AI_TEST_WINDOW_EXPIRED':'AI_TEST_AUTHORIZATION_UNAVAILABLE';
}
export async function advisorBudgetSnapshot(db,month){
 // One statement yields a consistent monthly/lifetime reading even with competing calls.
 return db.prepare(`WITH lifetime AS (
  SELECT COALESCE(SUM(CASE WHEN status='settled' THEN COALESCE(actual_micro,reserved_micro) ELSE 0 END),0) AS spentLife,
   COALESCE(SUM(CASE WHEN status!='settled' THEN reserved_micro ELSE 0 END),0) AS heldLife,
   COUNT(CASE WHEN status='uncertain' THEN 1 END) AS uncertainCount,
   COALESCE(SUM(CASE WHEN status!='settled' AND month=? THEN reserved_micro ELSE 0 END),0) AS ledgerMonthReserved,
   COALESCE(SUM(CASE WHEN status='settled' AND month=? THEN COALESCE(actual_micro,reserved_micro) ELSE 0 END),0) AS ledgerMonthSpent
  FROM ai_requests
 ) SELECT ai_budget.limit_micro,ai_budget.spent,ai_budget.reserved,lifetime.* FROM lifetime LEFT JOIN ai_budget ON ai_budget.month=?`).bind(month,month,month).first();
}
export function localBudgetReason(row,cap){
 if(!Number.isSafeInteger(cap)||cap<1)return 'LOCAL_BUDGET_UNAVAILABLE';
 if(!row||!['limit_micro','spent','reserved','spentLife','heldLife','ledgerMonthReserved','ledgerMonthSpent'].every(k=>Number.isSafeInteger(row[k])&&row[k]>=0))return 'LOCAL_BUDGET_UNAVAILABLE';
 if(row.reserved!==row.ledgerMonthReserved||row.spent!==row.ledgerMonthSpent)return 'LOCAL_BUDGET_RECONCILIATION_REQUIRED';
 const available=Math.min(row.limit_micro-row.spent,ceilingMicro-row.spentLife);
 if(available<=0)return 'LOCAL_BUDGET_EXHAUSTED';
 const remaining=Math.min(row.limit_micro-row.spent-row.reserved,ceilingMicro-row.spentLife-row.heldLife);
 if(cap>available)return 'LOCAL_WORST_CASE_EXCEEDS_BALANCE';
 if(cap>remaining)return 'LOCAL_BUDGET_HELD';
 return null;
}
export async function reservationBlock(db,month,cap){
 try{return localBudgetReason(await advisorBudgetSnapshot(db,month),cap)??'LOCAL_BUDGET_ADMISSION_CHANGED';}
 catch{return 'LOCAL_BUDGET_UNAVAILABLE';}
}
const actionable=new Set(['WORST_CASE_EXCEEDS_BUDGET','PROVIDER_WORST_CASE_EXCEEDS_BALANCE','PROVIDER_BUDGET_EXHAUSTED','PROVIDER_HTTP_429','KEY_BUDGET_UNVERIFIED']);
export function financialErrorCode(error){return actionable.has(error?.code)?error.code:actionable.has(error?.message)?error.message:null;}
