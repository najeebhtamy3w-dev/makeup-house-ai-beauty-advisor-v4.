package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Customer- and manager-scoped, explicitly reported memory; never clinical facts. */
final class CustomerMemoryScreen {
 interface Result {void accept(JSONObject response)throws Exception;}
 interface Host {void request(String method,String path,JSONObject body,Result result);boolean busy();}
 private static final String[] KEYS={"skin_type","hair_type","scalp_characteristics","goals","reported_sensitivities","current_products","preferences","reported_reactions","user_reported_note"};
 private static final String[] LABELS={"نوع البشرة","نوع الشعر","خصائص فروة الرأس","الأهداف التجميلية","الحساسيات المبلغ عنها","المنتجات الحالية","التفضيلات","تفاعلات سابقة مبلغ عنها","ملاحظة مبلغ عنها"};
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 private int generation;
 private static final class Item {final String key,value;final long revision;final boolean deleted;Item(String key,String value,long revision,boolean deleted){this.key=key;this.value=value;this.revision=revision;this.deleted=deleted;}}
 CustomerMemoryScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private static int index(String key){for(int i=0;i<KEYS.length;i++)if(KEYS[i].equals(key))return i;return -1;}
 private static String path(String customerId){if(customerId==null||!customerId.matches("[A-Za-z0-9_-]{1,80}"))throw new IllegalArgumentException("Invalid customer identity");return "/v1/customers/"+customerId+"/memory";}
 private void text(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(16);v.setPadding(8,8,8,8);v.setTextColor(0xff30272a);v.setSaveEnabled(false);content.addView(v);}
 private void button(String label,Runnable action){Button v=new Button(activity);v.setText(label);v.setTextColor(0xffffffff);v.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff70263e));v.setOnClickListener(view->{if(!host.busy())action.run();});content.addView(v);}
 void show(String customerId){
  String base=path(customerId);int current=++generation;
  host.request("GET",base,null,response->{
   if(current!=generation||activity.isFinishing()||activity.isDestroyed())return;
   Map<String,Item> items=read(response);render(customerId,current,items);
  });
 }
 private Map<String,Item> read(JSONObject response)throws JSONException {
  JSONArray active=response.getJSONArray("memories"),deleted=response.getJSONArray("deleted");
  if(active.length()+deleted.length()>KEYS.length||response.optBoolean("scientificVerified",true))throw new JSONException("Invalid memory response");
  Map<String,Item> out=new HashMap<>();
  for(int group=0;group<2;group++){
   JSONArray rows=group==0?active:deleted;
   for(int n=0;n<rows.length();n++){
    JSONObject row=rows.getJSONObject(n);String key=row.getString("key");long revision=row.getLong("revision");
    if(index(key)<0||out.containsKey(key)||revision<1||revision>2147483647L)throw new JSONException("Invalid memory identity");
    String value=group==0?row.getString("value"):"";
    if(group==0&&(value.trim().isEmpty()||value.length()>500||!"user_reported".equals(row.getString("source"))||!"active".equals(row.getString("state"))))throw new JSONException("Invalid memory source");
    out.put(key,new Item(key,value,revision,group==1));
   }
  }
  return out;
 }
 private void render(String customerId,int current,Map<String,Item> items){
  content.removeAllViews();text("ذاكرة العميل المبلغ عنها");
  text("هذه معلومات دوّنها المدير بناءً على ما أبلغ عنه العميل؛ ليست حقائق سريرية أو تشخيصًا أو إثباتًا للسلامة. التصحيح يستبدل القيمة السابقة في الاسترجاع. تُعزل هذه الذاكرة بحسب العميل وحساب المدير.");
  text("القراءة والتعديل هنا لا يرسلان البيانات إلى الذكاء السحابي. استخدامها في استشارة سحابية يتطلب موافقة AI المستقلة للعميل. لا تُدخل أرقام اتصال أو بريدًا أو معلومات شخصية غير لازمة.");
  Spinner keys=new Spinner(activity);keys.setAdapter(new ArrayAdapter<>(activity,android.R.layout.simple_spinner_dropdown_item,LABELS));keys.setSaveEnabled(false);content.addView(keys);
  button("إضافة أو تصحيح النوع المختار",()->{if(current!=generation)return;String key=KEYS[keys.getSelectedItemPosition()];edit(customerId,current,key,items.get(key));});
  button("تحديث الذاكرة من الخادم",()->show(customerId));
  int activeCount=0;
  for(int i=0;i<KEYS.length;i++){
   Item item=items.get(KEYS[i]);if(item==null||item.deleted)continue;activeCount++;
   text(LABELS[i]+" — إصدار "+item.revision+"\n"+item.value+"\nالمصدر: معلومة مبلغ عنها، غير مثبتة علميًا");
   button("تصحيح "+LABELS[i],()->edit(customerId,current,item.key,item));
   button("حذف "+LABELS[i],()->remove(customerId,current,item));
  }
  if(activeCount==0)text("لا توجد معلومات ذاكرة نشطة مسجلة لهذا العميل في حسابك.");
 }
 private void edit(String customerId,int current,String key,Item item){
  if(current!=generation||host.busy())return;int keyIndex=index(key);if(keyIndex<0)throw new IllegalArgumentException("Invalid memory key");
  long expected=item==null?0:item.revision;
  LinearLayout panel=new LinearLayout(activity);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(24,12,24,12);panel.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
  TextView note=new TextView(activity);note.setText("اكتب آخر معلومة صريحة أبلغ عنها العميل، بحد أقصى 500 حرف. لا تستنتج تشخيصًا أو ملاءمة منتج. الحفظ يصحح هذا النوع فقط، ولا يغيّر الملف التجميلي تلقائيًا.");panel.addView(note);
  EditText value=new EditText(activity);value.setHint(LABELS[keyIndex]+" — بدون بيانات اتصال");value.setText(item==null||item.deleted?"":item.value);value.setMinLines(3);value.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);value.setFilters(new InputFilter[]{new InputFilter.LengthFilter(500)});value.setSaveEnabled(false);value.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);panel.addView(value);
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle((item==null||item.deleted?"إضافة ":"تصحيح ")+LABELS[keyIndex]).setView(panel).setNegativeButton("إلغاء",null).setPositiveButton("حفظ المعلومة المبلغ عنها",null).create();
  dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
   if(current!=generation||host.busy())return;String reported=value.getText().toString().trim();
   if(reported.isEmpty()||reported.length()>500){value.setError("أدخل معلومة من 1 إلى 500 حرف");return;}
   try{JSONObject body=new JSONObject().put("value",reported).put("expectedRevision",expected);
    host.request("PUT",path(customerId)+"/"+key,body,response->{
     if(current!=generation)return;
     if(!key.equals(response.getString("key"))||response.getLong("revision")!=expected+1||!"user_reported".equals(response.getString("source")))throw new JSONException("Invalid memory update");
     value.setText("");dialog.dismiss();status.setText("حُفظ تصحيح الذاكرة؛ جارٍ تحديث القائمة");show(customerId);
    });
   }catch(JSONException e){status.setText("تعذر تجهيز تصحيح الذاكرة");}
  }));SecureDialogs.show(dialog);
 }
 private void remove(String customerId,int current,Item item){
  if(current!=generation||host.busy()||item.deleted)return;
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("حذف "+LABELS[index(item.key)]).setMessage("حذف القيمة من الذاكرة النشطة لهذا العميل وحسابك؟ لن تُستخدم القيمة المحذوفة في الاسترجاع اللاحق. لا يحذف ذلك ملف العميل أو محادثاته السابقة.").setNegativeButton("إلغاء",null).setPositiveButton("تأكيد الحذف",null).create();
  dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
   if(current!=generation||host.busy())return;
   try{host.request("DELETE",path(customerId)+"/"+item.key,new JSONObject().put("expectedRevision",item.revision),response->{if(current!=generation)return;dialog.dismiss();status.setText("حُذفت القيمة من الذاكرة النشطة");show(customerId);});}
   catch(JSONException e){status.setText("تعذر تجهيز حذف الذاكرة");}
  }));SecureDialogs.show(dialog);
 }
}
