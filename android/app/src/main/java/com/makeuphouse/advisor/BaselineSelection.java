package com.makeuphouse.advisor;

import java.util.regex.Pattern;

// Selection is a debug-client preference, never authentication or financial authority.
final class BaselineSelection {
 private static final Pattern PURE=Pattern.compile("pure-(single|multi)-[a-f0-9-]{36}");
 private static final Pattern INTEGRATED=Pattern.compile("v23-[a-f0-9-]{36}");
 private String selected;
 String selected(){return selected;}
 void restore(String mode){selected=("single".equals(mode)||"multi".equals(mode))?mode:null;}
 static String fromId(String id){
  if(id==null)return null;
  var match=PURE.matcher(id);
  return match.matches()?match.group(1):null;
 }
 String route(String existingId){return existingId==null?selected:fromId(existingId);}
 static boolean accepts(String requested,String id,String reported,boolean control){
  if(!control||id==null||!requested.equals(reported))return false;
  return requested.equals("integrated")?INTEGRATED.matcher(id).matches():requested.equals(fromId(id));
 }
}
