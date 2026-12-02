package com.makeuphouse.advisor;
import java.net.URI;
import java.net.URLDecoder;

/** Accept only the server's exact WhatsApp recipient and a single bounded text parameter. */
final class WhatsAppTarget {
 final String url,message,phone;
 private WhatsAppTarget(String url,String message,String phone){this.url=url;this.message=message;this.phone=phone;}
 boolean sameRecipientAndMessage(WhatsAppTarget other){return other!=null&&phone.equals(other.phone)&&message.equals(other.message);}
 static WhatsAppTarget parse(String value,String phone){
  if(value==null||value.length()>20000||phone==null||!phone.matches("\\+[1-9][0-9]{7,14}"))throw new IllegalArgumentException("Invalid WhatsApp target");
  URI uri=URI.create(value);
  if(!"https".equals(uri.getScheme())||!"wa.me".equals(uri.getHost())||uri.getUserInfo()!=null||uri.getPort()!=-1||uri.getFragment()!=null||!("/"+phone.substring(1)).equals(uri.getRawPath()))throw new IllegalArgumentException("Invalid WhatsApp target");
  String query=uri.getRawQuery();if(query==null||!query.startsWith("text=")||query.contains("&"))throw new IllegalArgumentException("Invalid message query");
  try{String message=URLDecoder.decode(query.substring(5),"UTF-8");if(message.trim().isEmpty()||message.length()>2000)throw new IllegalArgumentException("Invalid message");return new WhatsAppTarget(value,message,phone);}catch(java.io.UnsupportedEncodingException impossible){throw new IllegalStateException(impossible);}
 }
}
