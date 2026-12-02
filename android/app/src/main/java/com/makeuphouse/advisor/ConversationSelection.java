package com.makeuphouse.advisor;
import java.util.ArrayList;
import java.util.List;

/** Explicit employee choices are distinct from product context inherited from the server. */
final class ConversationSelection {
 private final ArrayList<String> selected=new ArrayList<>();
 private boolean changed;
 List<String> ids(){return new ArrayList<>(selected);}
 boolean needsSend(boolean newConversation){return newConversation||changed;}
 boolean toggle(String id){
  if(selected.contains(id))selected.remove(id);
  else {if(selected.size()>=5)return false;selected.add(id);}
  changed=true;return true;
 }
 void confirmed(List<String> ids){
  if(ids.size()>5||ids.stream().anyMatch(id->id==null||!id.matches("[A-Za-z0-9_-]{1,80}")))throw new IllegalArgumentException("Invalid product context");
  selected.clear();for(String id:ids)if(!selected.contains(id))selected.add(id);changed=false;
 }
 void reset(){selected.clear();changed=false;}
}
