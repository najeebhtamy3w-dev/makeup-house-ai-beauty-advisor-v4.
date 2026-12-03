package com.makeuphouse.advisor;
import java.util.*;

/** A decoded code is only an identity candidate; it never verifies a product. */
final class BarcodeIdentityPolicy {
 enum Format {EAN13(13),EAN8(8),UPCA(12);final int digits;Format(int digits){this.digits=digits;}}
 enum Status {CANDIDATE,NOT_FOUND,INVALID,AMBIGUOUS,UNAVAILABLE,BUSY}
 static final class Candidate {final Format format;final String value;Candidate(Format format,String value){this.format=format;this.value=value;}}
 static final class Result {final Status status;final String barcode;Result(Status status,String barcode){this.status=status;this.barcode=barcode;}}
 static boolean valid(Format format,String value){
  if(format==null||value==null||value.length()!=format.digits||!value.matches("[0-9]+"))return false;
  int sum=0,weight=3;for(int i=value.length()-2;i>=0;i--){sum+=(value.charAt(i)-'0')*weight;weight=4-weight;}
  return (10-sum%10)%10==value.charAt(value.length()-1)-'0';
 }
 static Result choose(List<Candidate> candidates){
  if(candidates==null)return new Result(Status.INVALID,null);
  if(candidates.isEmpty())return new Result(Status.NOT_FOUND,null);
  if(candidates.size()>16)return new Result(Status.AMBIGUOUS,null);
  LinkedHashSet<String> values=new LinkedHashSet<>();
  for(Candidate candidate:candidates){if(candidate==null||!valid(candidate.format,candidate.value))return new Result(Status.INVALID,null);values.add(candidate.value);}
  return values.size()==1?new Result(Status.CANDIDATE,values.iterator().next()):new Result(Status.AMBIGUOUS,null);
 }
 static boolean validImage(int width,int height,int bytes){return bytes>0&&bytes<=2*1024*1024&&width>=64&&height>=64&&width<=4096&&height<=4096&&(long)width*height<=16000000;}
 private BarcodeIdentityPolicy(){}
}
