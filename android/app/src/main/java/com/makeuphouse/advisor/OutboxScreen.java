package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.TimePickerDialog;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.text.InputType;
import android.widget.*;
import java.util.Calendar;
import java.util.TimeZone;
import java.util.UUID;
import java.text.SimpleDateFormat;
import java.util.Locale;
import org.json.*;

final class OutboxScreen {
 interface Result {void accept(JSONObject response)throws Exception;}
 interface Host {void request(String method,String path,JSONObject body,Result result);boolean busy();}
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 OutboxScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private void text(String message){TextView text=new TextView(activity);text.setText(message);text.setTextSize(16);text.setPadding(8,8,8,8);text.setTextIsSelectable(true);text.setSaveEnabled(false);content.addView(text);}
 private void button(String label,Runnable action){Button button=new Button(activity);button.setText(label);button.setOnClickListener(v->{if(!host.busy())action.run();});content.addView(button);}
 void show(){show(null);}
 private void show(String before){host.request("GET","/v1/outbox?includeScheduled=1"+(before==null?"":"&before="+Uri.encode(before)),null,response->{content.removeAllViews();text("المتابعات وWhatsApp");text("يفتح التطبيق المحادثة بالنص المعد، وتضغط إرسال يدويًا داخل WhatsApp.");JSONArray rows=response.getJSONArray("messages");if(rows.length()==0)text("لا توجد متابعات مفتوحة بموافقة تواصل سارية");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id"),state=row.getString("status");if(!row.isNull("due_at")){try{SimpleDateFormat utc=new SimpleDateFormat("yyyy-MM-dd HH:mm:ss",Locale.US);utc.setTimeZone(TimeZone.getTimeZone("UTC"));text("الموعد: "+java.text.DateFormat.getDateTimeInstance().format(utc.parse(row.getString("due_at"))));}catch(Exception invalid){text("تحقق من موعد المتابعة");}}text(row.optString("name")+"\n"+row.optString("phone")+"\n"+row.optString("body"));if(state.equals("pending"))button("مراجعة واعتماد الرسالة",()->confirm(id,"approve","هل راجعت النص والمستلم وتوافق على تجهيز الرسالة؟"));else{button(state.equals("opened")?"إعادة فتح المحادثة":"فتح المحادثة",()->open(id));if(state.equals("opened"))button("تأكيد الإرسال اليدوي",()->confirm(id,"confirmSent","هل ضغطت إرسال بالفعل داخل WhatsApp للعميل الصحيح؟"));}button("إلغاء المتابعة",()->confirm(id,"cancel","هل تريد إلغاء هذه المتابعة؟"));}if(!response.isNull("nextCursor"))button("متابعات أقدم",()->show(response.optString("nextCursor")));});}
 private void confirm(String id,String action,String message){SecureDialogs.show(new AlertDialog.Builder(activity).setMessage(message).setNegativeButton("رجوع",null).setPositiveButton("تأكيد",(d,w)->sendAction(id,action,r->show())).create());}
 private void sendAction(String id,String action,Result result){try{host.request("POST","/v1/outbox/"+Uri.encode(id),new JSONObject().put("action",action),result);}catch(JSONException invalid){status.setText("تعذر تجهيز الطلب");}}
 private void open(String id){sendAction(id,"open",response->reviewOpen(id,response));}
 private void reviewOpen(String id,JSONObject response)throws JSONException{
  JSONObject recipient=response.getJSONObject("recipient");WhatsAppTarget target=WhatsAppTarget.parse(response.getString("link"),recipient.getString("phone"));
  SecureDialogs.show(new AlertDialog.Builder(activity).setTitle("فتح محادثة العميل").setMessage(recipient.optString("name")+"\n"+target.phone+"\n\n"+target.message+"\n\nاضغط إرسال يدويًا بعد المراجعة داخل WhatsApp.").setNegativeButton("رجوع",(d,w)->show()).setPositiveButton("فتح WhatsApp",(d,w)->{
   sendAction(id,"open",fresh->{JSONObject current=fresh.getJSONObject("recipient");WhatsAppTarget latest=WhatsAppTarget.parse(fresh.getString("link"),current.getString("phone"));
    if(!target.sameRecipientAndMessage(latest)||!recipient.getString("id").equals(current.getString("id"))||!recipient.optString("name").equals(current.optString("name"))){status.setText("تغيرت بيانات المستلم أو الرسالة؛ راجع البيانات الجديدة");reviewOpen(id,fresh);return;}
    try{activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(latest.url)));}catch(ActivityNotFoundException missing){status.setText("لا يوجد تطبيق مناسب لفتح WhatsApp؛ يمكنك إعادة المحاولة من المتابعات");}show();
   });
  }).create());
 }
 void create(String customerId,String name,String phone){
  if(host.busy())return;String id=UUID.randomUUID().toString();
  LinearLayout form=new LinearLayout(activity);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(24,12,24,12);form.setLayoutDirection(android.view.View.LAYOUT_DIRECTION_RTL);
  TextView recipient=new TextView(activity);recipient.setText(name+"\n"+phone);form.addView(recipient);
  EditText body=new EditText(activity);body.setHint("اكتب رسالة المتابعة التجميلية بعد موافقة العميل على التواصل");body.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);body.setMaxLines(6);body.setSaveEnabled(false);form.addView(body);
  Calendar[] due={null};Button schedule=new Button(activity);schedule.setText("موعد المتابعة: الآن");form.addView(schedule);
  schedule.setOnClickListener(v->{Calendar chosen=Calendar.getInstance();new DatePickerDialog(activity,(picker,y,m,d)->{chosen.set(Calendar.YEAR,y);chosen.set(Calendar.MONTH,m);chosen.set(Calendar.DAY_OF_MONTH,d);new TimePickerDialog(activity,(clock,h,min)->{chosen.set(Calendar.HOUR_OF_DAY,h);chosen.set(Calendar.MINUTE,min);chosen.set(Calendar.SECOND,0);chosen.set(Calendar.MILLISECOND,0);due[0]=chosen;schedule.setText("موعد المتابعة: "+new SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.getDefault()).format(chosen.getTime()));},chosen.get(Calendar.HOUR_OF_DAY),chosen.get(Calendar.MINUTE),true).show();},chosen.get(Calendar.YEAR),chosen.get(Calendar.MONTH),chosen.get(Calendar.DAY_OF_MONTH)).show();});
  Button immediate=new Button(activity);immediate.setText("المتابعة الآن");immediate.setOnClickListener(v->{due[0]=null;schedule.setText("موعد المتابعة: الآن");});form.addView(immediate);
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("إعداد متابعة للعميل").setView(form).setNegativeButton("إلغاء",null).setPositiveButton("حفظ للمراجعة",null).create();dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{if(host.busy())return;String message=body.getText().toString().trim();if(message.isEmpty()||message.length()>2000){body.setError("اكتب نصًا لا يتجاوز 2000 حرف");return;}try{SimpleDateFormat utc=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US);utc.setTimeZone(TimeZone.getTimeZone("UTC"));JSONObject request=new JSONObject().put("customerId",customerId).put("body",message).put("dueAt",due[0]==null?JSONObject.NULL:utc.format(due[0].getTime()));host.request("PUT","/v1/outbox/"+id,request,response->{dialog.dismiss();show();});}catch(JSONException invalid){status.setText("تعذر تجهيز الرسالة");}}));SecureDialogs.show(dialog);
 }
}
