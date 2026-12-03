package com.makeuphouse.advisor;

import android.content.Context;
import android.os.SystemClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

/** Bounded, encrypted verified product snapshots. Call disk methods on an IO executor. */
final class KnowledgeCache {
 private static final String ALIAS="mh_product_knowledge_cache_v1";
 private static final int MAX_BYTES=2*1024*1024-64,MAX_PRODUCTS=100;
 private static final Object LOCK=new Object();
 private final Context context;private final AtomicFile file;private volatile OfflineKnowledgePolicy.Lease localLease;
 KnowledgeCache(Context context){this.context=context.getApplicationContext();file=new AtomicFile(new File(this.context.getFilesDir(),"verified_product_knowledge.enc"));}
 private int boot(){return Settings.Global.getInt(context.getContentResolver(),Settings.Global.BOOT_COUNT,-1);}
 private SecretKey key()throws Exception{
  KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
  KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());return generator.generateKey();
 }
 private JSONObject empty()throws JSONException{return new JSONObject().put("version",1).put("lease",JSONObject.NULL).put("products",new JSONArray());}
 private static boolean exact(JSONObject object,String...keys){if(object.length()!=keys.length)return false;for(String key:keys)if(!object.has(key))return false;return true;}
 private static String text(JSONObject object,String key,int max,boolean nullable)throws JSONException{
  if(nullable&&object.isNull(key))return null;Object raw=object.get(key);if(!(raw instanceof String))throw new JSONException("Invalid knowledge text");String value=(String)raw;if(value.length()>max||(!nullable&&value.trim().isEmpty())||value.matches("(?s).*[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f].*"))throw new JSONException("Invalid knowledge text");return value;
 }
 private static JSONObject product(JSONObject input)throws JSONException{
  String id=text(input,"id",80,false);if(!id.matches("[A-Za-z0-9_-]{1,80}"))throw new JSONException("Invalid product identity");
  if(!"verified".equals(input.getString("review_status")))throw new JSONException("Unverified product");
  Object version=input.get("revision");if(!(version instanceof Number)||((Number)version).doubleValue()!=((Number)version).longValue())throw new JSONException("Invalid product revision");long revision=((Number)version).longValue();if(revision<1||revision>=2147483647L)throw new JSONException("Invalid product revision");
  String barcode=text(input,"barcode",14,true);if(barcode!=null&&!barcode.matches("[0-9]{8,14}"))throw new JSONException("Invalid product barcode");
  String raw=text(input,"ingredients_json",40000,true);if(raw!=null){JSONArray ingredients=new JSONArray(raw);if(ingredients.length()>200)throw new JSONException("Ingredient list too large");for(int i=0;i<ingredients.length();i++){Object value=ingredients.get(i);if(!(value instanceof String)||((String)value).trim().isEmpty()||((String)value).length()>150)throw new JSONException("Invalid ingredient");}raw=ingredients.toString();}
  // Explicit allowlist: no customer fields, tokens, AI responses or commercial values.
  return new JSONObject().put("id",id).put("name",text(input,"name",250,false)).put("brand",nullable(text(input,"brand",150,true))).put("variant",nullable(text(input,"variant",150,true))).put("barcode",nullable(barcode)).put("revision",revision).put("review_status","verified").put("ingredients_json",nullable(raw));
 }
 private static Object nullable(String value){return value==null?JSONObject.NULL:value;}
 private static OfflineKnowledgePolicy.Lease lease(JSONObject root)throws JSONException{
  if(root.isNull("lease"))return null;JSONObject value=root.getJSONObject("lease");if(!exact(value,"verifiedWall","verifiedElapsed","expiresAt","bootCount"))throw new JSONException("Invalid offline lease");return new OfflineKnowledgePolicy.Lease(value.getLong("verifiedWall"),value.getLong("verifiedElapsed"),value.getLong("expiresAt"),value.getInt("bootCount"));
 }
 private JSONObject read()throws Exception{
  localLease=null;if(!file.getBaseFile().exists())return empty();byte[] envelope;
  try(InputStream input=file.openRead();ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] buffer=new byte[4096];int count;while((count=input.read(buffer))!=-1){if(out.size()+count>MAX_BYTES+64)throw new IOException("Knowledge cache size invalid");out.write(buffer,0,count);}envelope=out.toByteArray();}
  if(envelope.length<29)throw new IOException("Knowledge cache invalid");Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Arrays.copyOfRange(envelope,0,12)));byte[] plain=cipher.doFinal(envelope,12,envelope.length-12);if(plain.length>MAX_BYTES)throw new IOException("Knowledge cache too large");
  JSONObject root=new JSONObject(new String(plain,StandardCharsets.UTF_8));if(!exact(root,"version","lease","products")||root.getInt("version")!=1)throw new IOException("Knowledge cache version invalid");lease(root);JSONArray rows=root.getJSONArray("products");if(rows.length()>MAX_PRODUCTS)throw new IOException("Knowledge cache count invalid");Set<String> ids=new HashSet<>();
  for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);if(!exact(row,"product","cachedAt")||row.getLong("cachedAt")<=0)throw new IOException("Knowledge cache record invalid");JSONObject validated=product(row.getJSONObject("product"));if(!exact(row.getJSONObject("product"),"id","name","brand","variant","barcode","revision","review_status","ingredients_json")||!ids.add(validated.getString("id")))throw new IOException("Knowledge cache identity invalid");row.put("product",validated);}
  localLease=lease(root);return root;
 }
 private void write(JSONObject root)throws Exception{
  byte[] plain=root.toString().getBytes(StandardCharsets.UTF_8);if(plain.length>MAX_BYTES)throw new IOException("Knowledge cache limit reached");Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());byte[] encrypted=cipher.doFinal(plain);FileOutputStream stream=null;try{stream=file.startWrite();stream.write(cipher.getIV());stream.write(encrypted);file.finishWrite(stream);localLease=lease(root);}catch(Exception error){if(stream!=null)file.failWrite(stream);throw error;}
 }
 void onServerSessionVerified(long expiresAt)throws Exception{synchronized(LOCK){long wall=System.currentTimeMillis(),elapsed=SystemClock.elapsedRealtime();int boot=boot();if(boot<0||expiresAt<=wall)throw new IOException("Offline lease unavailable");JSONObject root;try{root=read();}catch(Exception damaged){file.delete();root=empty();}root.put("lease",new JSONObject().put("verifiedWall",wall).put("verifiedElapsed",elapsed).put("expiresAt",expiresAt).put("bootCount",boot));write(root);}}
 void cacheProduct(JSONObject serverProduct)throws Exception{synchronized(LOCK){String id=serverProduct.optString("id");if(!id.matches("[A-Za-z0-9_-]{1,80}"))throw new IOException("Invalid product identity");JSONObject root=read();JSONArray old=root.getJSONArray("products"),next=new JSONArray();for(int i=0;i<old.length();i++){JSONObject row=old.getJSONObject(i);if(!id.equals(row.getJSONObject("product").getString("id")))next.put(row);}if("verified".equals(serverProduct.optString("review_status"))){JSONObject snapshot;try{snapshot=product(serverProduct);}catch(Exception invalid){root.put("products",next);write(root);throw new IOException("Changed product cache invalidated");}next.put(new JSONObject().put("product",snapshot).put("cachedAt",System.currentTimeMillis()));}while(next.length()>MAX_PRODUCTS)next.remove(0);root.put("products",next);while(root.toString().getBytes(StandardCharsets.UTF_8).length>MAX_BYTES&&next.length()>0)next.remove(0);write(root);}}
 void applySync(JSONObject response,List<String> requested)throws Exception{synchronized(LOCK){
  if(requested==null||requested.isEmpty()||requested.size()>20||new HashSet<>(requested).size()!=requested.size()||!response.optBoolean("readOnly",false)||!"verified_catalog".equals(response.optString("source")))throw new IOException("Invalid sync contract");
  Set<String> remaining=new HashSet<>(requested);JSONArray updates=response.getJSONArray("products"),invalidated=response.getJSONArray("invalidatedIds");Map<String,JSONObject> replacements=new HashMap<>();
  for(int i=0;i<updates.length();i++){JSONObject p=product(updates.getJSONObject(i));String id=p.getString("id");if(!remaining.remove(id))throw new IOException("Unexpected sync product");replacements.put(id,p);}
  for(int i=0;i<invalidated.length();i++)if(!remaining.remove(invalidated.getString(i)))throw new IOException("Unexpected invalidation");if(!remaining.isEmpty())throw new IOException("Incomplete sync result");
  JSONObject root=read();JSONArray old=root.getJSONArray("products"),next=new JSONArray();for(int i=0;i<old.length();i++){JSONObject row=old.getJSONObject(i);if(!requested.contains(row.getJSONObject("product").getString("id")))next.put(row);}
  long at=System.currentTimeMillis();for(String id:requested)if(replacements.containsKey(id))next.put(new JSONObject().put("product",replacements.get(id)).put("cachedAt",at));while(next.length()>MAX_PRODUCTS)next.remove(0);root.put("products",next);while(root.toString().getBytes(StandardCharsets.UTF_8).length>MAX_BYTES&&next.length()>0)next.remove(0);write(root);
 }}
 private void authorize(JSONObject root,boolean sessionPresentAndUnexpired)throws Exception{if(!OfflineKnowledgePolicy.allowed(lease(root),sessionPresentAndUnexpired,System.currentTimeMillis(),SystemClock.elapsedRealtime(),boot()))throw new SecurityException("Offline authorization unavailable; reconnect");}
 boolean loadAuthorization(boolean sessionPresentAndUnexpired){synchronized(LOCK){try{authorize(read(),sessionPresentAndUnexpired);return true;}catch(Exception ignored){localLease=null;return false;}}}
 boolean authorized(boolean sessionPresentAndUnexpired){return OfflineKnowledgePolicy.allowed(localLease,sessionPresentAndUnexpired,System.currentTimeMillis(),SystemClock.elapsedRealtime(),boot());}
 JSONObject search(String query,boolean sessionPresentAndUnexpired)throws Exception{synchronized(LOCK){if(query==null||query.length()>120)throw new IllegalArgumentException("Invalid search");JSONObject root=read();authorize(root,sessionPresentAndUnexpired);JSONArray rows=root.getJSONArray("products"),found=new JSONArray();String needle=query.trim().toLowerCase(Locale.ROOT);for(int i=rows.length()-1;i>=0;i--){JSONObject row=rows.getJSONObject(i),p=row.getJSONObject("product");if(needle.isEmpty()||p.getString("name").toLowerCase(Locale.ROOT).contains(needle)||p.optString("brand").toLowerCase(Locale.ROOT).contains(needle)||p.optString("barcode").equals(needle))found.put(new JSONObject().put("id",p.getString("id")).put("name",p.getString("name")).put("brand",p.get("brand")).put("revision",p.getLong("revision")).put("cachedAt",row.getLong("cachedAt")));}authorize(root,sessionPresentAndUnexpired);return new JSONObject().put("products",found).put("offline",true);}}
 JSONObject detail(String id,boolean sessionPresentAndUnexpired)throws Exception{synchronized(LOCK){JSONObject root=read();authorize(root,sessionPresentAndUnexpired);JSONArray rows=root.getJSONArray("products");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);if(id.equals(row.getJSONObject("product").getString("id"))){authorize(root,sessionPresentAndUnexpired);return new JSONObject(row.toString()).put("offline",true);}}throw new FileNotFoundException("Product not cached");}}
 void clear(){synchronized(LOCK){localLease=null;file.delete();}}
}
