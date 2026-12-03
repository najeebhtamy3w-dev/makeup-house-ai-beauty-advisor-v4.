package com.makeuphouse.advisor;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** Byte and geometry limits shared by document import and the binary transport. */
final class ImageUploadPolicy {
 static final int MAX_SOURCE_BYTES=5*1024*1024;
 static final int MAX_IMAGE_BYTES=2*1024*1024;
 static final int MAX_TOTAL_BYTES=4*1024*1024;
 static final int MAX_IMAGES=3;
 private ImageUploadPolicy(){}
 static String mime(byte[] bytes){
  if(bytes==null)return null;
  if(bytes.length>=8&&(bytes[0]&255)==137&&bytes[1]==80&&bytes[2]==78&&bytes[3]==71&&bytes[4]==13&&bytes[5]==10&&bytes[6]==26&&bytes[7]==10)return "image/png";
  if(bytes.length>=3&&(bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255)return "image/jpeg";
  if(bytes.length>=12&&bytes[0]=='R'&&bytes[1]=='I'&&bytes[2]=='F'&&bytes[3]=='F'&&bytes[8]=='W'&&bytes[9]=='E'&&bytes[10]=='B'&&bytes[11]=='P')return "image/webp";
  return null;
 }
 static boolean dimensions(int width,int height){return width>=64&&height>=64&&width<=4096&&height<=4096&&(long)width*height<=16000000;}
 static byte[] readBounded(InputStream in,int limit)throws IOException{
  if(in==null||limit<1||limit>MAX_SOURCE_BYTES)throw new IOException("Invalid image source");
  ByteArrayOutputStream out=new ByteArrayOutputStream(Math.min(limit,65536));byte[] buffer=new byte[8192];int length,emptyReads=0;
  while((length=in.read(buffer))!=-1){if(length==0){if(++emptyReads>3)throw new IOException("Image source made no progress");continue;}emptyReads=0;if(length>limit-out.size())throw new IOException("Image exceeds size limit");out.write(buffer,0,length);}
  if(out.size()==0)throw new IOException("Empty image");return out.toByteArray();
 }
 static void batch(int count,long total)throws IOException{if(count<1||count>MAX_IMAGES||total<1||total>MAX_TOTAL_BYTES)throw new IOException("Image batch exceeds limit");}
}
