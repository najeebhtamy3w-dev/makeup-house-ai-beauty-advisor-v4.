package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;

public class SessionStateTest {
 private final String token=new String(new char[64]).replace('\0','a');
 @Test public void refreshesBeforeExpiryWithoutTreatingFreshSessionAsExpired(){
  SessionState state=new SessionState(token,1000000,"manager","owner","staff1",1);
  assertFalse(state.needsRefresh(1));assertTrue(state.needsRefresh(700000));assertTrue(state.needsRefresh(1000000));
 }
 @Test(expected=IllegalArgumentException.class) public void rejectsExpiredResponse(){new SessionState(token,10,"employee","staff","staff1",10);}
 @Test(expected=IllegalArgumentException.class) public void rejectsUnknownRole(){new SessionState(token,1000000,"customer","staff","staff1",1);}
 @Test(expected=IllegalArgumentException.class) public void rejectsMalformedToken(){new SessionState("short",1000000,"employee","staff","staff1",1);}
}
