package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.ActivityInfo;
import android.graphics.Typeface;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.*;
import org.json.*;

/** Native credential forms. Passwords and recovery secrets are never saved or copied. */
final class AuthScreen {
 interface Result {void accept(JSONObject result)throws Exception;}
 interface Host {
  void request(String path,String setupToken,JSONObject body,Result result);
  void authenticated(JSONObject response)throws Exception;
  boolean busy(); boolean hasStoredSession(); void retryStoredSession();boolean offlineAvailable();void showOffline();
 }
 private final Activity activity;
 private final LinearLayout content;
 private final TextView status;
 private final Host host;
 private boolean statusKnown,setupRequired,bootstrapAvailable=true;
 AuthScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private void heading(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(21);v.setTextColor(0xff70263e);v.setPadding(8,12,8,12);content.addView(v);}
 private void note(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(15);v.setPadding(8,8,8,8);v.setSaveEnabled(false);content.addView(v);}
 private EditText field(String hint,boolean secret,int max){
  EditText v=new EditText(activity);v.setHint(hint);v.setSingleLine(true);v.setSaveEnabled(false);v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
  v.setInputType(InputType.TYPE_CLASS_TEXT|(secret?InputType.TYPE_TEXT_VARIATION_PASSWORD:InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));
  v.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});content.addView(v);return v;
 }
 private Button button(String label,Runnable action){Button v=new Button(activity);v.setText(label);v.setTextColor(0xffffffff);v.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff70263e));v.setOnClickListener(view->{if(!host.busy())action.run();});content.addView(v);return v;}
 private boolean validLogin(String username,String password){if(!AuthInput.username(username)){status.setText("اسم المستخدم من 3 إلى 64 حرفًا: حروف أو أرقام أو . _ -");return false;}if(!AuthInput.password(password)){status.setText("كلمة المرور من 12 إلى 128 حرفًا، ولا تكون فراغات فقط");return false;}return true;}
 private JSONObject credentials(String username,String password)throws JSONException{return new JSONObject().put("username",username.trim()).put("password",password);}
 void showLogin(){
  content.removeAllViews();heading("تسجيل الدخول");note("حساب الموظف أو المدير. تظل كلمة المرور في هذه العملية فقط؛ تُحفظ الجلسة مشفرة في الجهاز.");
  EditText username=field("اسم المستخدم",false,64),password=field("كلمة المرور",true,128);
  button("تسجيل الدخول الآمن",()->{String name=username.getText().toString(),pass=password.getText().toString();if(!validLogin(name,pass))return;password.setText("");try{host.request("/v1/auth/login",null,credentials(name,pass),host::authenticated);}catch(JSONException e){status.setText("تعذر تجهيز بيانات الدخول");}});
  if(host.hasStoredSession())button("إعادة اتصال الجلسة المحفوظة",host::retryStoredSession);
  if(host.offlineAvailable())button("معرفة المنتجات المحفوظة دون اتصال",host::showOffline);
  button("استعادة الحساب",this::showRecovery);
  button("إعداد المدير لأول مرة",()->{if(!statusKnown){checkStatus(true);return;}if(!setupRequired){status.setText("إعداد المدير اكتمل؛ استخدم تسجيل الدخول أو الاستعادة");return;}if(!bootstrapAvailable){status.setText("التهيئة غير جاهزة في الخادم؛ يلزم تفعيل تهيئة المالك الآمنة");return;}showSetup();});
  button("التحقق من جاهزية تسجيل الدخول",()->checkStatus(false));
  if(statusKnown)note(setupRequired?"لم تكتمل تهيئة بيانات دخول المدير بعد.":"تسجيل الدخول بكلمة المرور مهيأ في الخادم.");
 }
 void checkStatus(boolean openSetup){
  host.request("/v1/auth/status",null,null,response->{
   if(!response.optBoolean("passwordLogin",false)||!(response.opt("setupRequired") instanceof Boolean))throw new JSONException("Invalid authentication readiness response");
   statusKnown=true;setupRequired=response.getBoolean("setupRequired");bootstrapAvailable=response.optBoolean("bootstrapAvailable",true);
   status.setText(setupRequired?(bootstrapAvailable?"تسجيل الدخول جاهز؛ يلزم إعداد المدير أولًا":"تسجيل الدخول متاح؛ تهيئة المدير تتطلب إعدادًا آمنًا في الخادم"):"خدمة تسجيل الدخول جاهزة");
   if(openSetup&&setupRequired&&bootstrapAvailable)showSetup();else if(openSetup)status.setText(setupRequired?"سر تهيئة المدير غير متاح في الخادم":"إعداد المدير اكتمل؛ سجّل الدخول أو استعد الحساب");
  });
 }
 private void showSetup(){
  content.removeAllViews();heading("تهيئة المدير الأولى");note("للمالك فقط. أدخل رمز تهيئة المالك من الملف الخاص الذي تسلمته، ثم أنشئ بيانات دخول المدير. سر التهيئة ليس رمز جلسة موظف ولن يُحفظ في الهاتف.");
  EditText setup=field("سر التهيئة لمرة واحدة",true,128),username=field("اسم مستخدم المدير",false,64),password=field("كلمة مرور جديدة — 12 حرفًا على الأقل",true,128),confirm=field("تأكيد كلمة المرور",true,128);
  button("إنشاء دخول المدير",()->{String name=username.getText().toString(),pass=password.getText().toString(),secret=setup.getText().toString().trim();if(!validLogin(name,pass))return;if(!pass.equals(confirm.getText().toString())){status.setText("تأكيد كلمة المرور غير مطابق");return;}if(!secret.matches("[A-Fa-f0-9]{64}")){status.setText("تحقق من سر التهيئة الآمن");return;}setup.setText("");password.setText("");confirm.setText("");try{host.request("/v1/auth/setup",secret,credentials(name,pass),host::authenticated);}catch(JSONException e){status.setText("تعذر تجهيز طلب التهيئة");}});
  button("العودة إلى تسجيل الدخول",this::showLogin);
 }
 private void showRecovery(){
  content.removeAllViews();heading("استعادة الحساب");note("استخدم رمز الاستعادة الذي حفظته عند إنشاء الحساب أو آخر تغيير لكلمة المرور. الاستعادة تُبطل الجلسات القديمة وتصدر رمز استعادة جديدًا.");
  EditText username=field("اسم المستخدم",false,64),code=field("رمز الاستعادة",true,64),password=field("كلمة مرور جديدة",true,128),confirm=field("تأكيد كلمة المرور الجديدة",true,128);
  button("استعادة وتغيير كلمة المرور",()->{String name=username.getText().toString(),pass=password.getText().toString(),recovery=code.getText().toString().trim();if(!validLogin(name,pass))return;if(!pass.equals(confirm.getText().toString())){status.setText("تأكيد كلمة المرور غير مطابق");return;}if(!AuthInput.recoveryCode(recovery)){status.setText("رمز الاستعادة يتكون من 64 حرفًا ورقمًا سداسيًا");return;}code.setText("");password.setText("");confirm.setText("");try{host.request("/v1/auth/recover",null,new JSONObject().put("username",name.trim()).put("recoveryCode",recovery).put("newPassword",pass),host::authenticated);}catch(JSONException e){status.setText("تعذر تجهيز طلب الاستعادة");}});
  button("العودة إلى تسجيل الدخول",this::showLogin);
 }
 void showChangePassword(){
  content.removeAllViews();heading("تغيير كلمة المرور");note("سيؤدي التغيير إلى إلغاء جميع جلسات الحساب السابقة وإصدار جلسة ورمز استعادة جديدين.");
  EditText current=field("كلمة المرور الحالية",true,128),password=field("كلمة مرور جديدة",true,128),confirm=field("تأكيد كلمة المرور الجديدة",true,128);
  button("تغيير كلمة المرور وإلغاء الجلسات السابقة",()->{String old=current.getText().toString(),next=password.getText().toString();if(!AuthInput.password(old)||!AuthInput.password(next)){status.setText("كلمة المرور من 12 إلى 128 حرفًا");return;}if(!next.equals(confirm.getText().toString())){status.setText("تأكيد كلمة المرور غير مطابق");return;}current.setText("");password.setText("");confirm.setText("");try{host.request("/v1/auth/change-password",null,new JSONObject().put("currentPassword",old).put("newPassword",next),host::authenticated);}catch(JSONException e){status.setText("تعذر تجهيز طلب تغيير كلمة المرور");}});
 }
 void showStaffCredentials(String staffId){
  if(staffId==null||!staffId.matches("[A-Za-z0-9_-]{1,80}"))throw new IllegalArgumentException("Invalid staff identity");
  content.removeAllViews();heading("بيانات دخول الموظف");note("تتطلب العملية كلمة مرور المدير الحالية، وتُلغي جلسات الموظف السابقة. على الموظف تغيير كلمة المرور بعد الدخول لحفظ رمز الاستعادة الخاص به.");
  EditText username=field("اسم مستخدم الموظف",false,64),password=field("كلمة مرور الموظف الجديدة",true,128),confirm=field("تأكيد كلمة مرور الموظف",true,128),manager=field("كلمة مرور المدير الحالية",true,128);
  button("حفظ بيانات الدخول وإلغاء جلسات الموظف السابقة",()->{String name=username.getText().toString(),pass=password.getText().toString(),stepUp=manager.getText().toString();if(!validLogin(name,pass))return;if(!pass.equals(confirm.getText().toString())){status.setText("تأكيد كلمة المرور غير مطابق");return;}if(!AuthInput.password(stepUp)){status.setText("أدخل كلمة مرور المدير الحالية");return;}password.setText("");confirm.setText("");manager.setText("");try{host.request("/v1/staff/"+staffId+"/credentials",null,new JSONObject().put("username",name.trim()).put("password",pass).put("managerPassword",stepUp),response->{content.removeAllViews();heading("حُفظت بيانات دخول الموظف");note("تم إلغاء جلساته السابقة. بلّغ الموظف ببياناته بصورة آمنة ليُسجّل الدخول ثم يغيّر كلمة المرور ويحفظ رمز الاستعادة.");status.setText("تم حفظ بيانات الدخول");});}catch(JSONException e){status.setText("تعذر تجهيز بيانات الموظف");}});
 }
 void showRecoveryCode(String code,Runnable acknowledged){
  if(!AuthInput.recoveryCode(code))throw new IllegalArgumentException("Invalid recovery response");
  final int previousOrientation=activity.getRequestedOrientation();activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LOCKED);
  LinearLayout panel=new LinearLayout(activity);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(24,16,24,16);
  TextView explanation=new TextView(activity);explanation.setText("هذا الرمز يظهر مرة واحدة. دوّنه الآن في مكان آمن خارج التطبيق. لا تشاركه؛ يسمح باستعادة الحساب وتغيير كلمة المرور.");panel.addView(explanation);
  TextView secret=new TextView(activity);secret.setText(code);secret.setTypeface(Typeface.MONOSPACE);secret.setTextSize(17);secret.setPadding(0,16,0,16);secret.setTextDirection(View.TEXT_DIRECTION_LTR);secret.setTextIsSelectable(false);secret.setSaveEnabled(false);secret.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);panel.addView(secret);
  CheckBox saved=new CheckBox(activity);saved.setText("دوّنت رمز الاستعادة في مكان آمن خارج التطبيق");saved.setSaveEnabled(false);panel.addView(saved);
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("احفظ رمز الاستعادة الآن").setView(panel).setCancelable(false).setPositiveButton("حفظت الرمز — متابعة",null).create();
  dialog.setOnShowListener(d->{if(dialog.getWindow()!=null){if(BuildConfig.DEBUG)dialog.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);else dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);}Button proceed=dialog.getButton(AlertDialog.BUTTON_POSITIVE);proceed.setEnabled(false);saved.setOnCheckedChangeListener((v,checked)->proceed.setEnabled(checked));proceed.setOnClickListener(v->{if(!saved.isChecked())return;secret.setText("");dialog.dismiss();activity.setRequestedOrientation(previousOrientation);acknowledged.run();});});SecureDialogs.show(dialog);
 }
}
