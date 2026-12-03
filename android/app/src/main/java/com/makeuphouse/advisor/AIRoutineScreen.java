package com.makeuphouse.advisor;

import android.app.Activity;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Cloud-generated proposals remain separate from human-authored and approved routines. */
final class AIRoutineScreen {
 interface Result {void accept(JSONObject response)throws Exception;}
 interface Host {void request(String method,String path,JSONObject body,Result result);boolean busy();List<String> selectedProducts();}
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 private String pendingCustomer;private JSONObject pending;
 AIRoutineScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private String base(String customer){return "/v1/customers/"+android.net.Uri.encode(customer)+"/ai-routines";}
 private void text(String value){TextView view=new TextView(activity);view.setText(value);view.setTextSize(16);view.setPadding(8,8,8,8);view.setSaveEnabled(false);view.setTextIsSelectable(true);content.addView(view);}
 private void button(String label,Runnable action){Button v=new Button(activity);v.setText(label);v.setOnClickListener(w->{if(!host.busy())action.run();});content.addView(v);}
 void show(String customer){
  if(!customer.equals(pendingCustomer)){pending=null;pendingCustomer=customer;}
  content.removeAllViews();text("الروتين الذكي — مقترحات للمراجعة");text("يتطلب موافقة العميل المستقلة للذكاء السحابي، وملفًا تجميليًا حديثًا ومنتجات موثقة. قد يطلب المستشار معلومات ناقصة أو يحيل إلى مختص. التوليد لا يعني اعتماد السلامة أو التوافق.");
  Spinner period=new Spinner(activity);String[] codes={"morning","evening","hair","scalp","general"};period.setAdapter(new ArrayAdapter<>(activity,android.R.layout.simple_spinner_dropdown_item,new String[]{"صباحي","مسائي","شعر","فروة الرأس","عام"}));content.addView(period);
  button("توليد مقترح من المنتجات المختارة",()->{
   List<String> selected=new ArrayList<>(host.selectedProducts());if(selected.isEmpty()||selected.size()>8){status.setText("اختر من منتج إلى 8 منتجات موثقة أولًا");return;}
   if(pending!=null){status.setText("يوجد طلب سابق؛ تحقق من نتيجته أو ابدأ طلبًا جديدًا صراحة");return;}
   try{pending=new JSONObject().put("requestId",UUID.randomUUID().toString()).put("period",codes[period.getSelectedItemPosition()]).put("productIds",new JSONArray(selected));send(customer);}catch(JSONException e){status.setText("تعذر تجهيز طلب التوليد");}
  });
  if(pending!=null){text("معرّف الطلب السابق: "+pending.optString("requestId"));button("التحقق من نتيجة الطلب السابق",()->detail(customer,pending.optString("requestId")));button("إعادة نفس الطلب دون تغيير هويته",()->send(customer));button("بدء طلب جديد بعد مراجعة نتيجة السابق",()->{SecureDialogs.show(new android.app.AlertDialog.Builder(activity).setTitle("طلب توليد جديد").setMessage("تحقق من نتيجة الطلب السابق أولًا. الطلب الجديد قد يستهلك ميزانية إضافية؛ لا يلغي طلبًا قيد التنفيذ.").setNegativeButton("إلغاء",null).setPositiveButton("بدء طلب جديد",(d,w)->{pending=null;show(customer);}).create());});}
  button("المقترحات المحفوظة لهذا العميل",()->host.request("GET",base(customer),null,response->{content.removeAllViews();text("مقترحات الروتين المحفوظة");JSONArray rows=response.getJSONArray("proposals");if(rows.length()==0)text("لا توجد مقترحات محفوظة ضمن صلاحيتك");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id");button(row.optString("createdAt")+" — "+row.optString("status"),()->detail(customer,id));}button("توليد مقترح جديد",()->show(customer));}));
 }
 private void send(String customer){if(pending==null||!customer.equals(pendingCustomer))return;host.request("POST",base(customer),pending,response->{if(response.has("result"))render(customer,response);else{status.setText("حالة الطلب: "+response.optString("status")+"؛ تحقق من النتيجة قبل طلب جديد");show(customer);}});}
 private void detail(String customer,String id){host.request("GET",base(customer)+"/"+android.net.Uri.encode(id),null,response->{if(response.has("result"))render(customer,response);else{status.setText("حالة الطلب: "+response.optString("status"));show(customer);}});}
 private void lines(JSONObject object,String key,String label)throws JSONException{JSONArray values=object.optJSONArray(key);if(values!=null&&values.length()>0){text(label);for(int i=0;i<values.length();i++)text("• "+values.getString(i));}}
 private void render(String customer,JSONObject response)throws JSONException{
  content.removeAllViews();JSONObject result=response.getJSONObject("result");text(result.getString("title"));text("مقترح مولّد بالذكاء — غير معتمد علميًا. لا تستخدمه قبل مراجعة التعليمات والتكرار والحساسية والتوافق.");
  HashMap<String,String> names=new HashMap<>();JSONArray products=response.optJSONArray("products");if(products!=null)for(int i=0;i<products.length();i++){JSONObject p=products.getJSONObject(i);names.put(p.getString("id"),p.getString("name"));}
  JSONArray steps=result.getJSONArray("steps");for(int i=0;i<steps.length();i++){JSONObject step=steps.getJSONObject(i);text((i+1)+". "+names.getOrDefault(step.getString("productId"),"منتج يحتاج تحققًا من الهوية")+"\n"+step.getString("instructions")+"\nالتكرار المقترح: "+step.getString("frequency"));}
  lines(result,"questions","معلومات يحتاجها المستشار:");lines(result,"warnings","التحذيرات:");lines(result,"limitations","حدود المقترح:");
  JSONArray evidence=response.optJSONArray("evidence");if(evidence!=null&&evidence.length()>0){text("الأدلة المتاحة — نطاق الدليل لا يثبت فعالية التركيبة كاملة:");for(int i=0;i<evidence.length();i++){JSONObject e=evidence.getJSONObject(i);text(e.optString("claim")+"\n"+e.optString("source",e.optString("sourceUrl",e.optString("source_url"))));}}
  String id=response.getString("id");button("إعادة التحقق من الموافقة والمعطيات الحالية",()->detail(customer,id));button("حذف المقترح",()->SecureDialogs.show(new android.app.AlertDialog.Builder(activity).setTitle("حذف المقترح").setMessage("سيُحذف المقترح المحفوظ لهذا العميل. لا تسترد العملية تكلفة استدعاء الذكاء السابق.").setNegativeButton("إلغاء",null).setPositiveButton("حذف",(d,w)->host.request("DELETE",base(customer)+"/"+android.net.Uri.encode(id),null,deleted->{if(pending!=null&&id.equals(pending.optString("requestId")))pending=null;show(customer);})).create()));button("العودة",()->show(customer));
 }
}
