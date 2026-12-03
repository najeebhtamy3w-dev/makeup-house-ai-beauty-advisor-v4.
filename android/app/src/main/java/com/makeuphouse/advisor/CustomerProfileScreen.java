package com.makeuphouse.advisor;
import android.app.Activity;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Explicit employee-entered cosmetic information; cloud consent uses its separate API. */
final class CustomerProfileScreen {
 interface Result{void accept(JSONObject response)throws Exception;}
 interface Host{void request(String method,String path,JSONObject body,Result result);boolean busy();void saved(String id);}
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 CustomerProfileScreen(Activity a,LinearLayout c,TextView s,Host h){activity=a;content=c;status=s;host=h;}
 private void text(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(16);v.setPadding(8,8,8,8);content.addView(v);}
 private EditText field(String hint,String value,int max,int type){EditText v=new EditText(activity);v.setHint(hint);v.setInputType(type);v.setText(value);v.setSaveEnabled(false);v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);v.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});content.addView(v);return v;}
 void create(){form(null,null);}
 void edit(String id){if(id==null||!id.matches("[A-Za-z0-9_-]{1,80}"))throw new IllegalArgumentException("Invalid customer identity");host.request("GET","/v1/customers/"+id,null,response->form(id,response.getJSONObject("customer")));}
 private void form(String id,JSONObject customer){
  JSONObject profile;try{profile=customer==null?new JSONObject():new JSONObject(customer.optString("cosmetic_profile_json","{}"));}catch(JSONException e){status.setText("الملف المحفوظ غير قابل للقراءة؛ لم يُعدّل");return;}
  String[] keys={"skin_type","hair_type","scalp_characteristics","goals","reported_sensitivities","reported_reactions","current_products","preferences"};String[] labels={"نوع البشرة — وصف العميل","نوع الشعر — وصف العميل","خصائص فروة الرأس — إفادة العميل","الأهداف التجميلية","الحساسيات المبلغ عنها؛ لا تتركها مبهمة","تفاعلات سابقة مبلغ عنها","المنتجات الحالية؛ الأسماء لا تعني تأكيد الهوية","التفضيلات التجميلية"};
  for(String key:keys)if(profile.has(key)&&(!(profile.opt(key) instanceof String)||profile.optString(key).length()>500)){status.setText("تحتاج بيانات الملف إلى مراجعة؛ لم تُختصر أو تُحفظ تلقائيًا");return;}
  content.removeAllViews();text(id==null?"إنشاء ملف عميل":"تعديل الملف التجميلي");text("المعلومات يبلّغ عنها العميل ولا تمثل تشخيصًا. لا تُسجّل اسم مرض أو استنتاجًا غير مؤكد كحقيقة. حفظ الملف لا يمنح موافقة AI السحابية؛ الموافقة مستقلة.");
  EditText name=field("اسم العميل",customer==null?"":customer.optString("name"),150,InputType.TYPE_CLASS_TEXT),phone=field("رقم الهاتف الكامل",customer==null?"":customer.optString("phone"),16,InputType.TYPE_CLASS_PHONE);
  CheckBox contact=new CheckBox(activity);contact.setText("موافقة العميل الصريحة على التواصل والمتابعات");contact.setChecked(customer!=null&&customer.optInt("contact_consent")==1);contact.setSaveEnabled(false);content.addView(contact);
  ArrayList<EditText> fields=new ArrayList<>();for(int i=0;i<keys.length;i++)fields.add(field(labels[i],profile.optString(keys[i],""),500,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE));
  text("عند عدم وجود حساسية أو منتجات حالية، دوّن إفادة العميل صراحةً؛ لا تعتبر الخانة الفارغة نفيًا. التوافق والملاءمة يحتاجان مراجعة المنتج والمكونات.");
  Button save=new Button(activity);save.setText("حفظ معلومات العميل");content.addView(save);save.setOnClickListener(v->{if(host.busy())return;String n=name.getText().toString().trim(),p=phone.getText().toString().trim();if(n.isEmpty()||!p.matches("\\+?[0-9]{7,15}")){status.setText("أكمل اسم العميل ورقم هاتف صحيحًا");return;}try{JSONObject values=new JSONObject();for(int i=0;i<keys.length;i++){String value=fields.get(i).getText().toString().trim();if(!value.isEmpty())values.put(keys[i],value);}JSONObject body=new JSONObject().put("name",n).put("phone",p).put("contactConsent",contact.isChecked()).put("profile",values);host.request(id==null?"POST":"PUT",id==null?"/v1/customers":"/v1/customers/"+id,body,response->host.saved(response.getString("id")));}catch(JSONException e){status.setText("تعذر تجهيز بيانات الملف");}});
 }
}
