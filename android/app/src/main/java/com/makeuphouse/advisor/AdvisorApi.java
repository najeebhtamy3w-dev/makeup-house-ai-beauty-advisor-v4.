package com.makeuphouse.advisor;

import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class AdvisorApi {
 private final String base;
 private final String token;
 AdvisorApi(String base,String token){
  this.base=checkedBase(base);
  if(token==null||!token.matches("[A-Za-z0-9_-]{43,128}"))throw new IllegalArgumentException("Invalid session");
  this.token=token;
 }
 private static String checkedBase(String base){
  URI u=URI.create(base);
  if(!"https".equals(u.getScheme())||u.getHost()==null||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null||u.getPort()!=-1||!(u.getPath().isEmpty()||u.getPath().equals("/"))||!u.getHost().equals("integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev"))throw new IllegalArgumentException("Invalid test server");
  return "https://"+u.getHost();
 }
 static final class ApiException extends IOException {
  final int status;
  final String code;
  ApiException(int status){this(status,null);}
  ApiException(int status,String code){super("HTTP "+status);this.status=status;this.code=code;}
 }
 static JSONObject authenticate(String base,String path,JSONObject body,String bootstrapToken)throws Exception{
  boolean status=path.equals("/v1/auth/status");
  if(!status&&!path.equals("/v1/auth/login")&&!path.equals("/v1/auth/setup")&&!path.equals("/v1/auth/recover"))throw new IllegalArgumentException("Invalid authentication route");
  if(path.equals("/v1/auth/setup")){
   if(bootstrapToken==null||!bootstrapToken.matches("[A-Za-z0-9_-]{43,128}"))throw new IllegalArgumentException("Invalid setup credential");
  }else if(bootstrapToken!=null)throw new IllegalArgumentException("Unexpected setup credential");
  return exchange(checkedBase(base),status?"GET":"POST",path,body,bootstrapToken);
 }
 JSONObject request(String path,JSONObject body)throws Exception{return request(body==null?"GET":"POST",path,body);}
 JSONObject request(String method,String path,JSONObject body)throws Exception{return exchange(base,method,path,body,token);}
 JSONObject uploadProductImage(String productId,byte[] bytes,String mime)throws Exception{
  if(productId==null||!productId.matches("[A-Za-z0-9_-]{1,80}")||bytes==null||bytes.length<1||bytes.length>ImageUploadPolicy.MAX_IMAGE_BYTES||mime==null||!mime.equals(ImageUploadPolicy.mime(bytes)))throw new IllegalArgumentException("Invalid product image upload");
  return exchangeBytes(base,"POST","/v1/products/"+productId+"/images",bytes,mime,token);
 }
 private static JSONObject exchange(String base,String method,String path,JSONObject body,String bearer)throws Exception{
  return exchangeBytes(base,method,path,body==null?null:body.toString().getBytes(StandardCharsets.UTF_8),"application/json",bearer);
 }
 private static JSONObject exchangeBytes(String base,String method,String path,byte[] body,String contentType,String bearer)throws Exception{
  if(!path.startsWith("/v1/")||path.contains("\\")||path.contains("#")||path.contains("\r")||path.contains("\n"))throw new IllegalArgumentException("Invalid API path");
  HttpURLConnection connection=(HttpURLConnection)new URL(base+path).openConnection();
  try{
   connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(15000);connection.setReadTimeout(120000);
   connection.setRequestMethod(method);connection.setRequestProperty("Accept","application/json");
   if(bearer!=null)connection.setRequestProperty("Authorization","Bearer "+bearer);
   if(body!=null){
    connection.setDoOutput(true);connection.setFixedLengthStreamingMode(body.length);connection.setRequestProperty("Content-Type",contentType);
    try(OutputStream out=connection.getOutputStream()){out.write(body);}
   }
   int status=connection.getResponseCode();if(status<200||status>=300){
    String code=null;
    try(InputStream error=connection.getErrorStream()){
     if(error!=null){
      ByteArrayOutputStream bounded=new ByteArrayOutputStream();
      byte[] buf=new byte[512];int length;
      while((length=error.read(buf))!=-1&&bounded.size()+length<=8192)bounded.write(buf,0,length);
      if(length==-1){
       String candidate=new JSONObject(bounded.toString("UTF-8")).optString("code");
       if(FinancialDiagnostics.explain(candidate)!=null)code=candidate;
      }
     }
    }catch(IOException|JSONException ignored){/* Never surface arbitrary error bodies. */}
    throw new ApiException(status,code);
   }
   if(status==204)return new JSONObject();
   try(InputStream in=connection.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
    byte[] buffer=new byte[4096];int length;
    while((length=in.read(buffer))!=-1){if(out.size()+length>1048576)throw new IOException("Response too large");out.write(buffer,0,length);}
    return new JSONObject(out.toString("UTF-8"));
   }
  }finally{connection.disconnect();}
 }
 String sessionToken(){return token;}
 JSONObject session()throws Exception{return request("/v1/session",null);}
 JSONObject refresh()throws Exception{return request("/v1/auth/refresh",new JSONObject());}
}
