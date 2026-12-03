package com.makeuphouse.advisor;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

final class SessionStore {
 static final Object LOCK=new Object();
 private static volatile long revision;
 static long revision(){return revision;}
 private static final String ALIAS="mh_advisor_session_v1";
 private final SharedPreferences prefs;
 SessionStore(Context context){prefs=context.getSharedPreferences("private_session",Context.MODE_PRIVATE);}
 private SecretKey key()throws Exception{
  KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
  if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
  KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
  generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
  return generator.generateKey();
 }
 static final class Record { final String token; final long expiresAt; Record(String token,long expiresAt){this.token=token;this.expiresAt=expiresAt;} }
 void save(String token,long expiresAt)throws Exception{synchronized(LOCK){
  if(token==null||!token.matches("[A-Za-z0-9_-]{43,128}")||expiresAt<=0)throw new IllegalArgumentException("Invalid session storage");
  String plain=new JSONObject().put("token",token).put("expiresAt",expiresAt).toString();
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());
  String value=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
  if(!prefs.edit().putString("encrypted",value).commit())throw new IllegalStateException("Session storage failed");
  revision++;
 }}
 Record load()throws Exception{synchronized(LOCK){
  String value=prefs.getString("encrypted",null);if(value==null)return null;
  String[] parts=value.split(":",-1);if(parts.length!=2)throw new IllegalStateException("Invalid session storage");
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
  String plain=new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
  // Read old encrypted token records once; the server refresh upgrades them.
  if(plain.matches("[A-Za-z0-9_-]{43,128}"))return new Record(plain,0);
  JSONObject record=new JSONObject(plain);String token=record.getString("token");long expiresAt=record.getLong("expiresAt");
  if(!token.matches("[A-Za-z0-9_-]{43,128}")||expiresAt<=0)throw new IllegalStateException("Invalid session storage");
  return new Record(token,expiresAt);
 }}
 void clear(){synchronized(LOCK){prefs.edit().clear().commit();revision++;}}
 void clearIfToken(String expected){synchronized(LOCK){try{Record record=load();if(record!=null&&record.token.equals(expected))clear();}catch(Exception ignored){/* Do not remove an unrecognized concurrent session. */}}}
}
