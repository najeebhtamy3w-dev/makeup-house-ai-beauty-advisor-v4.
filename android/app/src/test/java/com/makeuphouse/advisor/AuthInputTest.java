package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;

public class AuthInputTest {
 @Test public void usernamesSupportArabicAndCanonicalForms(){
  assertTrue(AuthInput.username("نجيب_مدير"));assertTrue(AuthInput.username("staff-01"));assertTrue(AuthInput.username(" Ｍａｎａｇｅｒ "));
  assertFalse(AuthInput.username("ab"));assertFalse(AuthInput.username("staff name"));assertFalse(AuthInput.username("a/b"));assertFalse(AuthInput.username("a@b"));
 }
 @Test public void passwordsPreserveSpacesButRejectBlankAndUnsafeLengths(){
  assertTrue(AuthInput.password("correct horse 12"));assertTrue(AuthInput.password("  correct horse  "));
  assertFalse(AuthInput.password("short"));assertFalse(AuthInput.password("            "));assertFalse(AuthInput.password(new String(new char[129]).replace('\0','x')));
 }
 @Test public void recoveryRequiresExactHexIdentity(){
  assertTrue(AuthInput.recoveryCode(new String(new char[64]).replace('\0','A')));
  assertFalse(AuthInput.recoveryCode(new String(new char[64]).replace('\0','z')));assertFalse(AuthInput.recoveryCode("short"));
 }
}
