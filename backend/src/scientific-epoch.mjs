// Capture before scientific context reads. Validate again before cloud calls and
// display, AND bind the returned condition into the result-write transaction.
// A successful check alone cannot make a later write atomic.
const valid=epoch=>epoch&&Object.keys(epoch).length===1&&Number.isSafeInteger(epoch.revision)&&epoch.revision>0;
export async function captureScientificEpoch(db){
 try{
 const row=await db.prepare('SELECT revision,typeof(revision) AS revision_type FROM knowledge_epochs WHERE singleton=1').first();
 if(!row||row.revision_type!=='integer'||!Number.isSafeInteger(row.revision)||row.revision<1)return {error:503};
 return {revision:row.revision};
 }catch{return {error:503};}
}
export async function verifyScientificEpoch(db,epoch){
 if(!valid(epoch))return false;
 const current=await captureScientificEpoch(db);return valid(current)&&current.revision===epoch.revision;
}
export function scientificEpochWriteCondition(epoch){
 if(!valid(epoch))return null;
 return {sql:"EXISTS(SELECT 1 FROM knowledge_epochs WHERE singleton=1 AND revision=? AND typeof(revision)='integer')",args:[epoch.revision]};
}
