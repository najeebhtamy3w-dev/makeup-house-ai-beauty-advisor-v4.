package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.json.*;

/** XLSX preview and explicit server-validated import. I/O belongs to the host executor. */
final class ProductImportScreen {
 interface Result {void accept(JSONObject result)throws Exception;}
 interface Host {void chooseFile();void request(JSONObject body,Result result);boolean busy();boolean manager();}
 static final class Prepared {
  final String productsJson,digest;final List<XlsxProductParser.Row> rows;
  Prepared(String productsJson,String digest,List<XlsxProductParser.Row> rows){this.productsJson=productsJson;this.digest=digest;this.rows=rows;}
 }
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 private Prepared pending;private String approvedDigest;
 ProductImportScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private void text(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(16);v.setPadding(8,8,8,8);v.setSaveEnabled(false);content.addView(v);}
 private void button(String label,Runnable action){Button v=new Button(activity);v.setText(label);v.setTextColor(0xffffffff);v.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff70263e));v.setOnClickListener(view->{if(!host.busy()&&host.manager())action.run();});content.addView(v);}
 void show(){pending=null;approvedDigest=null;content.removeAllViews();text("استيراد منتجات من Excel");text("ملف XLSX بحد أقصى 2MB و50 منتجًا. ورقة المنتجات الأولى ظاهرة. الأعمدة الخمسة: name, brand, variant, barcode, ingredients. نسّق الخلايا كنص، واحفظ الباركود بأصفاره الأولى. افصل المكونات بفاصلة منقوطة ; أو سطر جديد. لا صيغ أو أعمدة مالية. يُحفظ الاستيراد كمسودات تحتاج مراجعة الهوية والأدلة.");if(host.manager())button("اختيار ملف XLSX",host::chooseFile);else status.setText("الاستيراد للمدير فقط");}
 /** Call off the main thread. Closing the source is intentional. */
 static Prepared prepare(InputStream input)throws Exception {
  List<XlsxProductParser.Row> rows;try(InputStream source=input){rows=XlsxProductParser.parse(source);}
  JSONArray products=new JSONArray();for(XlsxProductParser.Row row:rows){JSONArray ingredients=new JSONArray();for(String ingredient:row.ingredients)ingredients.put(ingredient);products.put(new JSONObject().put("name",row.name).put("brand",row.brand.isEmpty()?JSONObject.NULL:row.brand).put("variant",row.variant.isEmpty()?JSONObject.NULL:row.variant).put("barcode",row.barcode).put("ingredients",ingredients));}
  String encoded=products.toString();if(encoded.getBytes(StandardCharsets.UTF_8).length>130900)throw new IOException("بيانات المنتجات تتجاوز حد طلب الخادم؛ قلل حجم الدفعة");return new Prepared(encoded,digest(encoded),rows);
 }
 private static String digest(String value)throws Exception{byte[] bytes=MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));StringBuilder out=new StringBuilder();for(byte b:bytes)out.append(String.format(Locale.ROOT,"%02x",b&255));return out.toString();}
 void showPreview(Prepared prepared){
  if(!host.manager())return;pending=prepared;approvedDigest=null;render(prepared,false);status.setText("راجع المعاينة ثم تحقق من التكرارات في الخادم");
 }
 private void render(Prepared prepared,boolean validated){
  content.removeAllViews();text("معاينة "+prepared.rows.size()+" منتجًا — لم تُستورد بعد");
  for(XlsxProductParser.Row row:prepared.rows)text(row.name+"\nالعلامة: "+row.brand+" — الإصدار: "+row.variant+"\nالباركود: "+row.barcode+"\nالمكونات: "+String.join("; ",row.ingredients));
  if(validated){text("نجح تحقق الخادم من الحقول والتكرارات. الموافقة التالية تستورد نفس البيانات المعروضة كمسودات.");button("تأكيد استيراد هذه الدفعة",()->confirm(prepared));}
  else button("التحقق من الدفعة لدى الخادم دون حفظ",()->validate(prepared));
  button("اختيار ملف آخر",()->{pending=null;approvedDigest=null;host.chooseFile();});
 }
 private JSONObject body(Prepared prepared,boolean dryRun)throws JSONException{return new JSONObject().put("products",new JSONArray(prepared.productsJson)).put("dryRun",dryRun);}
 private void validate(Prepared prepared){
  if(pending!=prepared)return;
  try{host.request(body(prepared,true),response->{if(pending!=prepared)return;if(response.getInt("valid")!=prepared.rows.size()||response.getInt("imported")!=0)throw new JSONException("Invalid import validation");approvedDigest=prepared.digest;render(prepared,true);status.setText("تحققت الدفعة دون حفظ؛ يلزم تأكيدك للاستيراد");});}
  catch(Exception e){status.setText("تعذر تجهيز الدفعة للتحقق");}
 }
 private void confirm(Prepared prepared){
  if(pending!=prepared||!prepared.digest.equals(approvedDigest))return;
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("تأكيد استيراد المنتجات").setMessage("استيراد "+prepared.rows.size()+" منتجًا كما ظهرت في المعاينة، بحالة مسودة تحتاج المراجعة؟").setNegativeButton("إلغاء",null).setPositiveButton("استيراد",(d,w)->{
   if(host.busy()||pending!=prepared||!prepared.digest.equals(approvedDigest))return;
   try{if(!digest(prepared.productsJson).equals(prepared.digest))throw new IllegalStateException("Changed import");host.request(body(prepared,false),response->{if(pending!=prepared)return;int imported=response.getInt("imported");if(imported!=prepared.rows.size()||!"draft".equals(response.getString("status")))throw new JSONException("Invalid import result");pending=null;approvedDigest=null;content.removeAllViews();text("تم استيراد "+imported+" منتجًا كمسودات. راجع الهوية والمكونات والأدلة قبل اعتمادها للاستشارات.");button("استيراد ملف آخر",this::show);status.setText("اكتمل الاستيراد");});}catch(Exception e){status.setText("تعذر تجهيز الاستيراد؛ أعد التحقق من الدفعة");}
  }).create();SecureDialogs.show(dialog);
 }
}
