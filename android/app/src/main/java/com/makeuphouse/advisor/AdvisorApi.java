package com.makeuphouse.advisor;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;
final class AdvisorApi {
 private final String base;
 private final String token;
 AdvisorApi(String base,String token) {
  URI u=URI.create(base);
  if(!"https".equals(u.getScheme())||u.getHost()==null||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null||u.getPort()!=-1||!(u.getPath().isEmpty()||u.getPath().equals("/"))||!u.getHost().equals("integration-r2-private-images-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev")) throw new IllegalArgumentException("Invalid test server");
  if(!token.matches("[A-Za-z0-9_-]{43,128}"))throw new IllegalArgumentException("Invalid session");
  this.base="https://"+u.getHost();this.token=token;
 }
 static final class ApiException extends IOException { final int status; ApiException(int status){super("HTTP "+status);this.status=status;} }
 JSONObject request(String path,JSONObject body)throws Exception{return request(body==null?"GET":"POST",path,body);}
 JSONObject request(String method,String path,JSONObject body)throws Exception {
  if(!path.startsWith("/v1/")||path.contains("\\")||path.contains("#")||path.contains("\r")||path.contains("\n"))throw new IllegalArgumentException("Invalid API path");
  HttpURLConnection c=(HttpURLConnection)new URL(base+path).openConnection();
  try {
   c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(120000);
   c.setRequestMethod(method);
   c.setRequestProperty("Authorization","Bearer "+token);c.setRequestProperty("Accept","application/json");
   if(body!=null){c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");try(OutputStream o=c.getOutputStream()){o.write(body.toString().getBytes(StandardCharsets.UTF_8));}}
   int status=c.getResponseCode();
   if(status<200||status>=300)throw new ApiException(status);
   if(status==204)return new JSONObject();
   try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1){if(out.size()+n>1048576)throw new IOException("Response too large");out.write(buf,0,n);}return new JSONObject(out.toString("UTF-8"));}
  }finally{c.disconnect();}
 }
 JSONObject session()throws Exception{return request("/v1/session",null);}
 JSONObject ask(String question,String consultation)throws Exception{JSONObject b=new JSONObject().put("question",question);if(consultation!=null)b.put("consultationId",consultation);return request("/v1/advisor",b);}
}
