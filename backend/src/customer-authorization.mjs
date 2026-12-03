// Cloud authorization is independent of optional memory retrieval.
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
export async function customerCloudSnapshot(db,staff,customerId){
 if(staff?.role!=='manager'||!validId(staff.id)||!validId(customerId))return {error:403};
 try{
 const row=await db.prepare("SELECT c.cosmetic_profile_json,c.cloud_ai_consent,c.cloud_ai_consent_at,(SELECT id FROM audit_events a WHERE a.entity_id=c.id AND a.action IN ('cloud_ai_consent_granted','cloud_ai_consent_revoked') ORDER BY a.rowid DESC LIMIT 1) AS consent_epoch FROM customers c WHERE c.id=? AND EXISTS(SELECT 1 FROM staff s WHERE s.id=? AND s.active=1 AND s.role='manager')").bind(customerId,staff.id).first();
 if(!row||row.cloud_ai_consent!==1)return {error:403};
 const state={customerId,staffId:staff.id,profile:row.cosmetic_profile_json??null,consentAt:row.cloud_ai_consent_at??null,consentEpoch:row.consent_epoch??null};
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(state)))),x=>x.toString(16).padStart(2,'0')).join('');return {...state,fingerprint};
 }catch{return {error:503};}
}
export async function verifyCustomerCloudSnapshot(db,staff,customerId,snapshot){
 if(!snapshot||snapshot.error)return false;
 const current=await customerCloudSnapshot(db,staff,customerId);return !current.error&&current.fingerprint===snapshot.fingerprint;
}
export function customerCloudWriteCondition(staff,customerId,snapshot){
 if(!snapshot||snapshot.error||snapshot.customerId!==customerId||snapshot.staffId!==staff.id)return null;
 return {sql:"EXISTS(SELECT 1 FROM customers c WHERE c.id=? AND c.cloud_ai_consent=1 AND c.cosmetic_profile_json IS ? AND c.cloud_ai_consent_at IS ? AND (SELECT id FROM audit_events a WHERE a.entity_id=c.id AND a.action IN ('cloud_ai_consent_granted','cloud_ai_consent_revoked') ORDER BY a.rowid DESC LIMIT 1) IS ?) AND EXISTS(SELECT 1 FROM staff WHERE id=? AND active=1 AND role='manager')",args:[customerId,snapshot.profile,snapshot.consentAt,snapshot.consentEpoch,staff.id]};
}
