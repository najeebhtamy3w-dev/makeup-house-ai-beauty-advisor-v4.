import {isBillableEndpoint,ProviderDispatchBlocked} from './provider-dispatch.mjs';
// Request-local accounting. Paid requests are sequential; literature queries
// may run alongside one another, but do not open a billable provider slot.
export function observeAdvisorSpend(fetcher){
 let pending=false,unknown=false,attempted=false,total=0;
 return {
  async transport(url,options){
   if(isBillableEndpoint(url)){
    if(pending||unknown)throw Error('Unresolved advisor provider usage');
    const previouslyAttempted=attempted;
    pending=true;attempted=true;
    try{return await fetcher(url,options);}
    catch(error){
     if(error instanceof ProviderDispatchBlocked){pending=false;attempted=previouslyAttempted;}
     throw error;
    }
   }
   return fetcher(url,options);
  },
  onUsage(usage){
   const cost=usage?.cost,micro=typeof cost==='number'?Math.ceil(cost*1000000):NaN;
   if(!pending||!Number.isSafeInteger(micro)||cost<0||!Number.isSafeInteger(total+micro)){unknown=true;return;}
   total+=micro;pending=false;
  },
  get attempted(){return attempted;},
  knownWithin(cap){return !unknown&&!pending&&total<=cap?total:null;}
 };
}

// Apply a terminal transition once. A lost acknowledgement is reconciled
// against this request's own exact terminal row, never by debiting again.
export async function settleAdvisorSpend(db,{id,month,cap},actual,status='uncertain'){
 if(!Number.isSafeInteger(actual)||actual<0||actual>cap)return false;
 try{
  const rows=await db.batch([
   db.prepare("UPDATE ai_budget SET reserved=reserved-?,spent=spent+? WHERE month=? AND reserved>=? AND EXISTS(SELECT 1 FROM ai_requests WHERE id=? AND month=? AND reserved_micro=? AND status=?)").bind(cap,actual,month,cap,id,month,cap,status),
   db.prepare("UPDATE ai_requests SET status='settled',actual_micro=? WHERE id=? AND month=? AND reserved_micro=? AND status=? AND changes()=1").bind(actual,id,month,cap,status)
  ]);
  if(rows.length===2&&rows.every(row=>row.meta.changes===1))return true;
 }catch{ /* The transaction may have committed without an acknowledgement. */ }
 try{
  const row=await db.prepare("SELECT status,actual_micro FROM ai_requests WHERE id=? AND month=? AND reserved_micro=?").bind(id,month,cap).first();
  return row?.status==='settled'&&row.actual_micro===actual;
 }catch{return false;}
}
