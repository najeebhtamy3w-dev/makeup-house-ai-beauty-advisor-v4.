package com.makeuphouse.advisor;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;

/** Normalizes locally typed digits without guessing the order or the calendar. */
final class InventoryExpiryInput {
 static String parse(String raw){
  String date=raw.trim();
  if(date.isEmpty())return null;
  if(date.length()!=10)throw new IllegalArgumentException("Expected YYYY-MM-DD");
  char[] chars=date.toCharArray();
  for(int i=0;i<chars.length;i++){
   char c=chars[i];
   if(c>='\u0660'&&c<='\u0669')chars[i]=(char)('0'+c-'\u0660');
   else if(c>='\u06f0'&&c<='\u06f9')chars[i]=(char)('0'+c-'\u06f0');
  }
  String iso=new String(chars);
  if(!iso.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))throw new IllegalArgumentException("Expected YYYY-MM-DD");
  try{LocalDate.parse(iso);}catch(DateTimeParseException invalid){throw new IllegalArgumentException("Invalid calendar date",invalid);}
  return iso;
 }
 private InventoryExpiryInput(){}
}
