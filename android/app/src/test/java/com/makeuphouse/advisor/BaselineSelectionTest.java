package com.makeuphouse.advisor;

import org.junit.Test;
import static org.junit.Assert.*;

public class BaselineSelectionTest {
 private static final String UUID="12345678-abcd-1234-abcd-123456789012";
 @Test public void newConversationKeepsTheExplicitExperimentWithoutReusingAnId(){
  var preference=new BaselineSelection();
  assertNull(preference.route(null));
  for(var mode:new String[]{"single","multi"}){
   preference.restore(mode);
   assertEquals(mode,preference.route("pure-"+mode+"-"+UUID));
   assertEquals(mode,preference.route(null));
  }
  preference.restore("integrated");
  assertNull(preference.route(null));
 }
 @Test public void anExistingConversationKeepsItsOwnRouteAndRestoreDoesNotCreateAnId(){
  var preference=new BaselineSelection();
  preference.restore("single");
  assertNull(preference.route("v23-"+UUID));
  assertEquals("multi",preference.route("pure-multi-"+UUID));
  assertEquals("single",preference.route(null));
  preference.restore("unrecognized");
  assertNull(preference.route(null));
 }
 @Test public void aMissingWrongOrUnconfirmedControlCannotBeUsedToSendRaw(){
  assertTrue(BaselineSelection.accepts("single","pure-single-"+UUID,"single",true));
  assertFalse(BaselineSelection.accepts("single","v23-"+UUID,"single",true));
  assertFalse(BaselineSelection.accepts("multi","pure-single-"+UUID,"single",true));
  assertFalse(BaselineSelection.accepts("single","pure-single-"+UUID,"single",false));
  assertFalse(BaselineSelection.accepts("single",null,"single",true));
  assertTrue(BaselineSelection.accepts("integrated","v23-"+UUID,"integrated",true));
 }
}
