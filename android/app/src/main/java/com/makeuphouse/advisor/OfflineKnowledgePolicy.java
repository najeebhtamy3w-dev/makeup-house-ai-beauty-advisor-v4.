package com.makeuphouse.advisor;

/** A short local lease for read-only product knowledge; never an offline AI entitlement. */
final class OfflineKnowledgePolicy {
 static final long MAX_LEASE_MS=8*60*60*1000L;
 static final long CLOCK_DRIFT_MS=2*60*1000L;
 static final class Lease {
  final long verifiedWall,verifiedElapsed,expiresAt;final int bootCount;
  Lease(long verifiedWall,long verifiedElapsed,long expiresAt,int bootCount){
   if(verifiedWall<=0||verifiedElapsed<0||expiresAt<=verifiedWall||bootCount<0)throw new IllegalArgumentException("Invalid offline lease");
   this.verifiedWall=verifiedWall;this.verifiedElapsed=verifiedElapsed;this.expiresAt=expiresAt;this.bootCount=bootCount;
  }
 }
 static boolean allowed(Lease lease,boolean storedSessionPresentAndUnexpired,long wall,long elapsed,int bootCount){
  if(lease==null||!storedSessionPresentAndUnexpired||bootCount<0||lease.bootCount!=bootCount||wall<=0||elapsed<lease.verifiedElapsed)return false;
  long age=elapsed-lease.verifiedElapsed;
  if(age>=MAX_LEASE_MS||wall>=lease.expiresAt||wall<lease.verifiedWall)return false;
  // Subtraction is bounded before comparison to avoid overflow on corrupt clocks.
  long wallAge=wall-lease.verifiedWall;
  return wallAge>=Math.max(0,age-CLOCK_DRIFT_MS)&&wallAge<=age+CLOCK_DRIFT_MS;
 }
 private OfflineKnowledgePolicy(){}
}
