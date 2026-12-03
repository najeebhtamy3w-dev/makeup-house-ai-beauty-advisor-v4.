package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;

public final class OfflineKnowledgePolicyTest {
 private static final long WALL=1700000000000L,ELAPSED=600000L;
 private OfflineKnowledgePolicy.Lease lease(){return new OfflineKnowledgePolicy.Lease(WALL,ELAPSED,WALL+OfflineKnowledgePolicy.MAX_LEASE_MS,8);}
 @Test public void validSessionWithinSameBootPermitsReadOnlyKnowledge(){assertTrue(OfflineKnowledgePolicy.allowed(lease(),true,WALL+300000,ELAPSED+300000,8));}
 @Test public void logoutOrExpiredStoredSessionDeniesEvenFreshLease(){assertFalse(OfflineKnowledgePolicy.allowed(lease(),false,WALL+1,ELAPSED+1,8));assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL+OfflineKnowledgePolicy.MAX_LEASE_MS,ELAPSED+OfflineKnowledgePolicy.MAX_LEASE_MS,8));}
 @Test public void rebootDeniedEvenWhenNewUptimeExceedsOldUptime(){assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL+1200000,ELAPSED+1200000,9));assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL+1,1,8));}
 @Test public void unavailableBootIdentityFailsClosed(){assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL+1,ELAPSED+1,-1));}
 @Test public void clockRollbackCannotExtendLease(){assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL-1,ELAPSED+1,8));assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL+1000,ELAPSED+300000,8));}
 @Test public void LargeForwardClockChangeRequiresOnlineVerification(){assertFalse(OfflineKnowledgePolicy.allowed(lease(),true,WALL+600000,ELAPSED+1,8));}
 @Test public void LongServerExpiryStillHasEightHourMonotonicMaximum(){OfflineKnowledgePolicy.Lease longLease=new OfflineKnowledgePolicy.Lease(WALL,ELAPSED,WALL+30*24*60*60*1000L,8);long age=OfflineKnowledgePolicy.MAX_LEASE_MS;assertFalse(OfflineKnowledgePolicy.allowed(longLease,true,WALL+age,ELAPSED+age,8));}
 @Test public void smallClockAdjustmentDoesNotDisableOrdinaryRead(){assertTrue(OfflineKnowledgePolicy.allowed(lease(),true,WALL+30000,ELAPSED+60000,8));}
 @Test public void malformedOrMissingLeaseCannotAuthorize(){assertFalse(OfflineKnowledgePolicy.allowed(null,true,WALL,ELAPSED,8));try{new OfflineKnowledgePolicy.Lease(WALL,-1,WALL+1,8);fail();}catch(IllegalArgumentException expected){}try{new OfflineKnowledgePolicy.Lease(WALL,ELAPSED,WALL,8);fail();}catch(IllegalArgumentException expected){}}
}
