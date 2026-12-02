package com.makeuphouse.advisor;

/** Validated session metadata, independent of Android UI and storage. */
final class SessionState {
 final String token,role,username,staffId;
 final long expiresAt;
 SessionState(String token,long expiresAt,String role,String username,String staffId,long now){
  if(token==null||!token.matches("[A-Za-z0-9_-]{43,128}")||expiresAt<=now||!("manager".equals(role)||"employee".equals(role))||username==null||username.trim().isEmpty()||username.length()>80||staffId==null||!staffId.matches("[A-Za-z0-9_-]{1,80}"))throw new IllegalArgumentException("Invalid session response");
  this.token=token;this.expiresAt=expiresAt;this.role=role;this.username=username;this.staffId=staffId;
 }
 boolean needsRefresh(long now){return expiresAt-now<=5*60*1000L;}
}
