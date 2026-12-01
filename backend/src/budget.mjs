// Atomic reservation in integer microdollars. Unknown outcomes retain reservation.
export async function reserve(db,month,amount) {
 if(!/^\d{4}-\d{2}$/.test(month)||!Number.isSafeInteger(amount)||amount<=0) throw new Error('Invalid reservation');
 const result=await db.prepare('UPDATE ai_budget SET reserved=reserved+? WHERE month=? AND spent+reserved+?<=limit_micro').bind(amount,month,amount).run();
 return result.meta.changes===1;
}
