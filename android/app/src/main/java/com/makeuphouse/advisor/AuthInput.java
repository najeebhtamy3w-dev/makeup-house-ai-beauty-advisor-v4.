package com.makeuphouse.advisor;

import java.text.Normalizer;

final class AuthInput {
 private AuthInput(){}
 static boolean username(String value){
  if(value==null)return false;
  String normalized=Normalizer.normalize(value.trim(),Normalizer.Form.NFKC);
  return normalized.matches("[\\p{L}\\p{N}_.-]{3,64}");
 }
 static boolean password(String value){return value!=null&&value.length()>=12&&value.length()<=128&&!value.trim().isEmpty();}
 static boolean recoveryCode(String value){return value!=null&&value.matches("[a-fA-F0-9]{64}");}
}
