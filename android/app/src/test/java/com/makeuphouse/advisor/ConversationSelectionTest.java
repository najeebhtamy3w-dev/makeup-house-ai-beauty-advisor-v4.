package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.Collections;

public class ConversationSelectionTest {
 @Test public void inheritedProductsDoNotOverrideServerTopicReset(){
  ConversationSelection selection=new ConversationSelection();selection.confirmed(Arrays.asList("product1"));
  assertFalse(selection.needsSend(false));selection.confirmed(Collections.emptyList());assertTrue(selection.ids().isEmpty());
 }
 @Test public void explicitSelectionAndRemovalAreSentOnce(){
  ConversationSelection selection=new ConversationSelection();assertTrue(selection.needsSend(true));
  selection.toggle("product1");assertTrue(selection.needsSend(false));selection.confirmed(selection.ids());assertFalse(selection.needsSend(false));
  selection.toggle("product1");assertTrue(selection.needsSend(false));assertTrue(selection.ids().isEmpty());
 }
 @Test public void maxFiveProductsAndSnapshotsCannotMutateState(){
  ConversationSelection selection=new ConversationSelection();for(int i=0;i<5;i++)assertTrue(selection.toggle("p"+i));
  assertFalse(selection.toggle("sixth"));selection.ids().clear();assertEquals(5,selection.ids().size());selection.reset();assertTrue(selection.ids().isEmpty());
 }
}
