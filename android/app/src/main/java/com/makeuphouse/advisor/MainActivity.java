package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.concurrent.*;
import org.json.*;

public final class MainActivity extends Activity {
 private static final String BASE="https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev";
 private final ExecutorService io=Executors.newSingleThreadExecutor();
 private volatile AdvisorApi api; private volatile SessionState sessionState; private volatile boolean sessionPersistenceFailed; private AuthScreen auth; private SessionStore sessions; private InventoryScreen inventory; private OutboxScreen outbox; private RoutinesScreen routines;private CustomerMemoryScreen customerMemory;private CustomerProfileScreen customerProfiles;private KnowledgeCache knowledge;private OfflineKnowledgeScreen offline;private volatile long offlineExpiry,offlineRevision=-1; private VisionScreen vision; private ProductImportScreen productImport;
 private static final int PICK_PRODUCT_XLSX=4104;private boolean awaitingProductImport;private int productImportGeneration;
 private String role="",consultation,activeCustomerId,pendingSavedToken; private int generation=0; private boolean busy=false;
 private LinearLayout content; private TextView status;
 private Spinner navigation; private ScrollView scroll;
 private AdvisorUiScope.Photo pendingAdvisorPhoto;
 private AdvisorUiScope.Key pendingRoutineScope;
 private JSONObject pendingRoutine;
 private String pendingRoutineId;
 private AdvisorUiScope.Key advisorScope(){return AdvisorUiScope.key(consultation,activeCustomerId,generation);}
 private void clearAdvisorHandoffs(){pendingAdvisorPhoto=null;pendingRoutineScope=null;pendingRoutine=null;pendingRoutineId=null;}
 private final ConversationSelection selectedProducts=new ConversationSelection();
 private final ArrayList<AdvisorLine> messages=new ArrayList<>();
 private record AdvisorLine(String label,String body) {}
 private static final class BaselineWindowClosed extends java.io.IOException {}
 private final BaselineSelection baseline=new BaselineSelection();
 private String restoredBaselineStaff,restoredBaselineMode,baselineModel="";
 @Override protected void onSaveInstanceState(Bundle state){
  super.onSaveInstanceState(state);
  if(BuildConfig.DEBUG&&sessionState!=null){
   state.putString("baselineStaff",sessionState.staffId);state.putString("baselineMode",baseline.selected());
  }
 }
 private interface Work {JSONObject run(AdvisorApi client)throws Exception;}
 private interface Done {void accept(JSONObject result)throws Exception;}
 private interface Failed {void accept(Exception error);}
 @Override public void onCreate(Bundle state){super.onCreate(state);if(BuildConfig.DEBUG&&state!=null){restoredBaselineStaff=state.getString("baselineStaff");restoredBaselineMode=state.getString("baselineMode");}if(BuildConfig.DEBUG)getWindow().clearFlags(8192);else getWindow().setFlags(8192,8192);setContentView(R.layout.activity_main);
  content=findViewById(R.id.content);status=findViewById(R.id.status);navigation=findViewById(R.id.navigation);scroll=findViewById(R.id.scroll);sessions=new SessionStore(this);knowledge=new KnowledgeCache(this);offline=new OfflineKnowledgeScreen(this,content,status,new OfflineKnowledgeScreen.Host(){public boolean authorized(){return offlineAvailable();}public boolean busy(){return MainActivity.this.busy;}public void search(String query,OfflineKnowledgeScreen.Result result){offlineRead(query,null,result);}public void detail(String id,OfflineKnowledgeScreen.Result result){offlineRead(null,id,result);}});inventory=new InventoryScreen(this,content,status,new InventoryScreen.Host(){public void request(String method,String path,JSONObject body,InventoryScreen.Result result){task(client->client.request(method,path,body),response->result.accept(response));}public boolean busy(){return MainActivity.this.busy;}public boolean manager(){return role.equals("manager");}});
  outbox=new OutboxScreen(this,content,status,new OutboxScreen.Host(){public void request(String method,String path,JSONObject body,OutboxScreen.Result result){task(client->client.request(method,path,body),response->result.accept(response));}public boolean busy(){return MainActivity.this.busy;}});
  routines=new RoutinesScreen(this,content,status,new RoutinesScreen.Host(){public void request(String method,String path,JSONObject body,RoutinesScreen.Result result){task(client->client.request(method,path,body),response->result.accept(response));}public boolean busy(){return MainActivity.this.busy;}public java.util.List<String> selectedProducts(){return selectedProducts.ids();}});
  vision=new VisionScreen(this,content,status,new VisionScreen.Host(){
   public void perform(VisionScreen.Request request,VisionScreen.Result result,VisionScreen.Failure failure){task(client->request.run(client),response->result.accept(response),failure::accept);}
   public boolean busy(){return MainActivity.this.busy;}public boolean manager(){return role.equals("manager");}public void productDetails(String id){product(id);}
   public AdvisorUiScope.Key advisorScope(){return MainActivity.this.advisorScope();}
   public void reusePhoto(AdvisorUiScope.Photo photo){
    if(!photo.usableFor(advisorScope()))return;
    pendingAdvisorPhoto=photo;navigation.setSelection(0);chat();
    status.setText("الصورة جاهزة للإرفاق عند الإرسال بعد توثيق إصدار المنتج");
   }
  });
  productImport=new ProductImportScreen(this,content,status,new ProductImportScreen.Host(){
   public void chooseFile(){chooseProductImportFile();}public void request(JSONObject body,ProductImportScreen.Result result){task(client->client.request("/v1/products/import",body),response->result.accept(response));}public boolean busy(){return MainActivity.this.busy;}public boolean manager(){return role.equals("manager");}
  });
  customerProfiles=new CustomerProfileScreen(this,content,status,new CustomerProfileScreen.Host(){public void request(String method,String path,JSONObject body,CustomerProfileScreen.Result result){task(client->client.request(method,path,body),response->result.accept(response));}public boolean busy(){return MainActivity.this.busy;}public void saved(String id){if(id.equals(activeCustomerId)){consultation=null;activeCustomerId=null;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();}customer(id);}});
  customerMemory=new CustomerMemoryScreen(this,content,status,new CustomerMemoryScreen.Host(){public void request(String method,String path,JSONObject body,CustomerMemoryScreen.Result result){task(client->client.request(method,path,body),response->result.accept(response));}public boolean busy(){return MainActivity.this.busy;}});
  auth=new AuthScreen(this,content,status,new AuthScreen.Host(){
   public void request(String path,String setupToken,JSONObject body,AuthScreen.Result result){authRequest(path,setupToken,body,result);}
   public void authenticated(JSONObject response)throws Exception{acceptAuthentication(response);}
   public boolean busy(){return MainActivity.this.busy;}
   public boolean hasStoredSession(){return pendingSavedToken!=null;}
   public void retryStoredSession(){restoreSession();}
   public boolean offlineAvailable(){return MainActivity.this.offlineAvailable();}public void showOffline(){offline.show();}
  });
  navigation.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){public void onNothingSelected(AdapterView<?> p){} public void onItemSelected(AdapterView<?> p,View v,int position,long id){if(api!=null)show(position);}});
  if(BuildConfig.DEBUG&&acceptDevInitialization())return;
  auth.showLogin();busy=true;status.setText("جارٍ استعادة الجلسة الآمنة…");
  io.execute(()->{try{final SessionStore.Record stored=loadSessionForRestore();runOnUiThread(()->{if(!alive())return;busy=false;if(stored!=null){pendingSavedToken=stored.token;restoreSession();}else auth.checkStatus(false);});}catch(Exception e){runOnUiThread(()->{if(!alive())return;busy=false;auth.showLogin();status.setText("تعذر قراءة الجلسة المحفوظة؛ سجّل الدخول بكلمة المرور");});}});
 }
 private boolean acceptDevInitialization(){
  android.net.Uri u=getIntent().getData();
  if(u==null||!"mh-v33-isolation".equals(u.getScheme())||!"initialize".equals(u.getHost())||u.getQuery()!=null||u.getFragment()==null)return false;
  final String token=u.getFragment();getIntent().setData(null);
  if(!token.matches("[a-f0-9]{64}"))return false;
  busy=true;status.setText("جارٍ تهيئة DEV TEST MODE الآمن…");
  io.execute(()->{try{JSONObject response=new AdvisorApi(BASE,token).request("GET","/v1/dev-test/session",null);SessionState state=readSession(response);persistSession(state);runOnUiThread(()->{if(!alive())return;busy=false;installSession(state);connectedScreen();});}catch(Exception e){runOnUiThread(()->{busy=false;auth.showLogin();status.setText("رابط التهيئة منتهي أو غير صالح؛ لا ترسل بيانات الدخول في المحادثة");});}});return true;
 }
 private static final class AccountChangedException extends java.io.IOException {}
 private SessionStore.Record loadSessionForRestore()throws Exception{synchronized(SessionStore.LOCK){try{SessionStore.Record record=sessions.load();offlineExpiry=record==null?0:record.expiresAt;offlineRevision=SessionStore.revision();knowledge.loadAuthorization(record!=null&&record.expiresAt>System.currentTimeMillis());if(record!=null&&record.expiresAt>0&&record.expiresAt<=System.currentTimeMillis()){sessions.clearIfToken(record.token);return null;}return record;}catch(Exception e){sessions.clear();throw e;}}}
 private boolean alive(){return !isDestroyed()&&!isFinishing()&&!io.isShutdown();}
 private SessionState readSession(JSONObject response)throws Exception{
  JSONObject staff=response.getJSONObject("staff");
  return new SessionState(response.getString("token"),response.getLong("expiresAt"),staff.getString("role"),staff.getString("username"),staff.getString("id"),System.currentTimeMillis());
 }
 private void persistSession(SessionState state){
  try{sessions.save(state.token,state.expiresAt);sessionPersistenceFailed=false;offlineExpiry=state.expiresAt;offlineRevision=SessionStore.revision();try{knowledge.onServerSessionVerified(state.expiresAt);}catch(Exception cacheUnavailable){knowledge.clear();}}
  catch(Exception e){sessions.clear();knowledge.clear();offlineExpiry=0;sessionPersistenceFailed=true;}
 }
 private void installSession(SessionState state){sessionState=state;api=new AdvisorApi(BASE,state.token);role=state.role;pendingSavedToken=null;}
 private SessionState refreshStoredSession(AdvisorApi candidate,boolean force)throws Exception{
  synchronized(SessionStore.LOCK){
   if(!alive())throw new java.io.InterruptedIOException("Activity closed");
   SessionStore.Record stored=sessions.load();SessionState state=sessionState;
   if(stored==null&&!sessionPersistenceFailed)throw new AdvisorApi.ApiException(401);
   AdvisorApi active=stored==null?candidate:new AdvisorApi(BASE,stored.token);
   if(stored!=null&&stored.expiresAt>0&&stored.expiresAt<=System.currentTimeMillis()){sessions.clearIfToken(stored.token);throw new AdvisorApi.ApiException(401);}
   boolean changed=stored!=null&&(state==null||!stored.token.equals(state.token));
   if(!force&&!changed&&state!=null&&!state.needsRefresh(System.currentTimeMillis()))return state;
   try{JSONObject response; if(BuildConfig.DEBUG){try{response=active.request("GET","/v1/dev-test/session",null);}catch(AdvisorApi.ApiException devFailure){if(devFailure.status!=404)throw devFailure;response=active.refresh();}}else response=active.refresh();SessionState refreshed=readSession(response);persistSession(refreshed);if(state!=null&&!state.staffId.equals(refreshed.staffId))throw new AccountChangedException();return refreshed;}
   catch(AdvisorApi.ApiException e){if(e.status==401)sessions.clearIfToken(active.sessionToken());throw e;}
  }
 }
 private AdvisorApi freshSession(AdvisorApi candidate)throws Exception{
  SessionState refreshed=refreshStoredSession(candidate,false);installSession(refreshed);return api;
 }
 private void restoreSession(){
  if(!alive()||busy||pendingSavedToken==null)return;
  String saved=pendingSavedToken;int current=generation;busy=true;status.setText("جارٍ التحقق من الجلسة المحفوظة…");
  io.execute(()->{try{SessionState state=refreshStoredSession(new AdvisorApi(BASE,saved),true);runOnUiThread(()->{if(!alive()||current!=generation)return;busy=false;installSession(state);connectedScreen();});}
  catch(Exception e){boolean invalid=e instanceof AdvisorApi.ApiException&&((AdvisorApi.ApiException)e).status==401;runOnUiThread(()->{if(!alive()||current!=generation)return;busy=false;if(invalid)pendingSavedToken=null;auth.showLogin();status.setText(invalid?"انتهت الجلسة؛ أدخل اسم المستخدم وكلمة المرور":authenticationError(e,"/v1/auth/refresh"));});}});
 }
 private void authRequest(String path,String setupToken,JSONObject body,AuthScreen.Result done){
  if(!alive()||busy)return;
  boolean staffCredentials=path.matches("/v1/staff/[A-Za-z0-9_-]{1,80}/credentials");boolean protectedRoute=path.equals("/v1/auth/change-password")||staffCredentials;if(protectedRoute&&api==null){auth.showLogin();return;}
  int current=generation;AdvisorApi candidate=api;busy=true;navigation.setEnabled(false);status.setText("جارٍ التحقق الآمن…");
  io.execute(()->{try{
   final JSONObject result;final SessionState state;
   synchronized(SessionStore.LOCK){
    if(!alive())throw new java.io.InterruptedIOException("Activity closed");
    result=protectedRoute?freshSession(candidate).request(staffCredentials?"PUT":"POST",path,body):AdvisorApi.authenticate(BASE,path,body,setupToken);
    state=path.equals("/v1/auth/status")||staffCredentials?null:readSession(result);
    if(state!=null){if(!protectedRoute)knowledge.clear();if(!path.endsWith("login")&&!result.has("recoveryCode"))throw new IllegalStateException("Missing recovery response");if(result.has("recoveryCode")&&!AuthInput.recoveryCode(result.getString("recoveryCode")))throw new IllegalStateException("Invalid recovery response");persistSession(state);}
   }
   runOnUiThread(()->{if(!alive()||current!=generation)return;busy=false;navigation.setEnabled(true);if(state!=null)installSession(state);try{done.accept(result);}catch(Exception e){status.setText("استجابة تسجيل الدخول غير صالحة؛ لم تُعرض بيانات سرية");}});
  }catch(Exception e){runOnUiThread(()->{if(!alive()||current!=generation)return;busy=false;navigation.setEnabled(true);if(e instanceof AccountChangedException){clearSession();status.setText("تغيّر الحساب في الجهاز؛ سجّل الدخول مجددًا");}else status.setText(authenticationError(e,path));});}});
 }
 private String authenticationError(Exception e,String path){
  if(e instanceof AdvisorApi.ApiException){int code=((AdvisorApi.ApiException)e).status;
   if(code==400)return "بيانات الدخول غير صالحة؛ تحقق من الحقول ومتطلبات كلمة المرور";
   if(code==401){if(path.endsWith("recover"))return "تعذر التحقق من اسم المستخدم أو رمز الاستعادة";if(path.endsWith("setup"))return "سر تهيئة المدير غير صالح أو لم يعد مسموحًا";if(path.endsWith("credentials"))return "كلمة مرور المدير غير صحيحة أو انتهت الجلسة";if(path.endsWith("change-password"))return "كلمة المرور الحالية غير صحيحة أو انتهت الجلسة";return "اسم المستخدم أو كلمة المرور غير صحيحة أو انتهت الجلسة";}
   if(code==409)return "تغيّرت حالة الحساب أو اكتملت التهيئة؛ تحقق من الجاهزية ثم سجّل الدخول";
   if(code==429)return "محاولات كثيرة؛ انتظر قبل إعادة المحاولة";
   if(code==503)return "خدمة بيانات الدخول غير جاهزة في الخادم؛ يلزم استكمال إعدادها أو ترحيل قاعدة البيانات";
   if(code==403)return "لا تسمح صلاحيتك بهذه العملية";
   if(code==404)return path.endsWith("credentials")?"حساب الموظف غير متاح":"مسار تسجيل الدخول غير متاح في نسخة الخادم الحالية";
   return "تعذر إتمام التحقق الآمن ("+code+")";
  }
  if(e instanceof IllegalArgumentException||e instanceof JSONException)return "استجابة أو بيانات الدخول غير صالحة؛ تحقق من نسخة التطبيق والخادم";
  return "تعذر الاتصال بخدمة الدخول؛ تحقق من الإنترنت وأعد المحاولة. الجلسة المحفوظة لم تُحذف";
 }
 private void acceptAuthentication(JSONObject response)throws Exception{
  generation++;awaitingProductImport=false;if(vision!=null)vision.clear();consultation=null;activeCustomerId=null;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();
  if(response.has("recoveryCode")){navigation.setVisibility(View.GONE);content.removeAllViews();text("اكتمل تأمين الحساب. احفظ رمز الاستعادة للمتابعة.");auth.showRecoveryCode(response.getString("recoveryCode"),this::connectedScreen);}
  else connectedScreen();
 }
 private void connectedScreen(){
  if(!alive()||api==null)return;
  if(restoredBaselineStaff!=null&&sessionState!=null&&restoredBaselineStaff.equals(sessionState.staffId))baseline.restore(restoredBaselineMode);
  restoredBaselineStaff=null;restoredBaselineMode=null;
  navigation.setVisibility(View.VISIBLE);navigation.setEnabled(true);
  String[] sections=role.equals("manager")?new String[]{"المستشار الذكي","المنتجات","المحادثات","العملاء","الموظفون","المتابعات وWhatsApp","الإعدادات"}:new String[]{"المستشار الذكي","المنتجات","المحادثات","الإعدادات"};
  navigation.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,sections));
  status.setText(sessionPersistenceFailed?"متصل؛ تعذر حفظ الجلسة في الجهاز. ستحتاج لتسجيل الدخول عند إعادة فتح التطبيق":"متصل — "+(role.equals("manager")?"مدير":"موظف"));show(0);
 }
 private void task(Work work,Done done){task(work,done,null);}
 private void task(Work work,Done done,Failed failure){if(isDestroyed()||isFinishing()||io.isShutdown()||busy||api==null)return;busy=true;navigation.setEnabled(false);int current=generation;AdvisorApi client=api;status.setText("جارٍ الاتصال…");
  io.execute(()->{AdvisorApi active=client;try{active=freshSession(client);JSONObject result=work.run(active);runOnUiThread(()->{if(isDestroyed()||current!=generation)return;busy=false;navigation.setEnabled(true);status.setText("متصل");try{done.accept(result);}catch(Exception e){status.setText("تعذر قراءة استجابة الخادم");}});
  }catch(Exception e){if(e instanceof AdvisorApi.ApiException&&((AdvisorApi.ApiException)e).status==401)sessions.clearIfToken(active.sessionToken());runOnUiThread(()->{if(isDestroyed()||current!=generation)return;busy=false;navigation.setEnabled(true);if(e instanceof AccountChangedException){clearSession();status.setText("تغيّر الحساب في الجهاز؛ أُغلق سياق الحساب السابق. سجّل الدخول مجددًا");}else if(e instanceof AdvisorApi.ApiException&&((AdvisorApi.ApiException)e).status==401){clearSession();status.setText("انتهت الجلسة؛ سجّل الدخول مجددًا");}else if(failure!=null){failure.accept(e);}else{status.setText(error(e));}});}});
 }
 private String error(Exception e){if(e instanceof AdvisorApi.ApiException){AdvisorApi.ApiException apiError=(AdvisorApi.ApiException)e;int s=apiError.status;String financial=FinancialDiagnostics.explain(apiError.code);if(financial!=null)return financial;if(s==400)return "بيانات غير صالحة؛ تحقق من الحقول";if(s==409)return "تغيّر السجل أو تعارض الحفظ؛ أعد تحميله قبل التعديل";if(s==403)return "الصلاحية أو موافقة العميل لا تسمح بهذه العملية";if(s==422)return "حُجب حفظ الروتين؛ تحقق من الحساسية وهوية المنتجات وإصداراتها";if(s==429)return "هذا الخادم لم يحدد سبب الحجب. راجع حالة نافذة الاختبار والميزانية من الإعدادات.";if(s==503)return "الخدمة غير جاهزة؛ راجع إعدادات الخادم";if(s==404)return "السجل غير متاح أو لم تعد لديك صلاحية عرضه";return "تعذر إتمام الطلب ("+s+")";}return "تعذر الاتصال؛ تحقق من الإنترنت ثم أعد المحاولة";}
 private TextView text(String value){TextView view=new TextView(this);view.setText(value);view.setTextSize(16);view.setTextColor(0xff30272a);view.setPadding(8,8,8,8);view.setTextIsSelectable(true);view.setSaveEnabled(false);content.addView(view);return view;}
 private EditText input(String hint){EditText view=new EditText(this);view.setHint(hint);view.setSaveEnabled(false);view.setMaxLines(4);content.addView(view);return view;}
 private Button button(String label,Runnable action){Button view=new Button(this);view.setText(label);view.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff70263e));view.setTextColor(0xffffffff);view.setOnClickListener(v->{if(!busy)action.run();});content.addView(view);return view;}
 private void show(int position){content.removeAllViews();String name=(String)navigation.getItemAtPosition(position);switch(name){case "المنتجات":products();break;case "المحادثات":history(null);break;case "العملاء":customers();break;case "الموظفون":staff();break;case "المتابعات وWhatsApp":outbox.show();break;case "الإعدادات":settings();break;default:chat();}}
 private static String encode(String value){return android.net.Uri.encode(value);}
 private String render(JSONObject answer){StringBuilder result=new StringBuilder(answer.optString("answer"));JSONArray claims=answer.optJSONArray("claims");if(claims!=null)for(int i=0;i<claims.length();i++){JSONObject claim=claims.optJSONObject(i);if(claim!=null){result.append("\n• ").append(claim.optString("text"));JSONArray ids=claim.optJSONArray("evidenceIds");if(ids!=null)result.append("\nالمراجع: ").append(ids);}}JSONArray limits=answer.optJSONArray("limitations");if(limits!=null)for(int i=0;i<limits.length();i++)result.append("\n⚠ ").append(limits.optString(i));java.util.HashSet<String> cited=new java.util.HashSet<>();if(claims!=null)for(int i=0;i<claims.length();i++){JSONObject claim=claims.optJSONObject(i);JSONArray ids=claim==null?null:claim.optJSONArray("evidenceIds");if(ids!=null)for(int j=0;j<ids.length();j++)cited.add(ids.optString(j));}JSONArray evidence=answer.optJSONArray("evidence");if(evidence!=null)for(int i=0;i<evidence.length();i++){JSONObject e=evidence.optJSONObject(i);if(e==null||!cited.contains(e.optString("id")))continue;String source=e.optString("source");try{java.net.URI uri=java.net.URI.create(source);if("https".equals(uri.getScheme())&&uri.getHost()!=null&&uri.getUserInfo()==null)result.append("\nالمصدر ").append(e.optString("id")).append(" — ").append(e.optString("type")).append("\n").append(source);}catch(IllegalArgumentException ignored){}}JSONArray stock=answer.optJSONArray("availability");if(stock!=null)for(int i=0;i<stock.length();i++){JSONObject item=stock.optJSONObject(i);if(item!=null)result.append("\n\nالتوفر المحلي للمنتج ").append(item.optString("productId")).append("\n").append(InventoryScreen.summary(item));}return result.toString();}
 private void showAdvisorRoutine(){
  final JSONObject preview=pendingRoutine;final AdvisorUiScope.Key key=pendingRoutineScope;final String id=pendingRoutineId;
  if(preview==null||key==null||!key.equals(advisorScope())||!key.canReviewRoutine()||!role.equals("manager"))return;
  JSONObject result=preview.optJSONObject("result");JSONArray steps=result==null?null:result.optJSONArray("steps");
  if(!"human_confirmation_required".equals(preview.optString("status"))||result==null||!"routine".equals(result.optString("kind"))||steps==null||steps.length()==0)return;
  text("مسودة روتين غير محفوظة — "+result.optString("title"));
  text("راجع الهوية والتعليمات والتكرار. الحفظ لا يعني اعتماد السلامة أو الفعالية.");
  JSONArray labels=preview.optJSONArray("products");
  for(int i=0;i<steps.length();i++){
   JSONObject step=steps.optJSONObject(i);if(step==null)continue;
   String product=step.optString("productId");int revision=step.optInt("productRevision");
   if(labels!=null)for(int j=0;j<labels.length();j++){
    JSONObject identity=labels.optJSONObject(j);
    if(identity!=null&&product.equals(identity.optString("id"))&&revision==identity.optInt("revision")){
     product=identity.optString("name",product);break;
    }
   }
   text((i+1)+". "+product+" — إصدار "+revision+"\n"+step.optString("instructions")+"\n"+step.optString("frequency"));
  }
  for(String field:new String[]{"warnings","limitations"}){
   JSONArray lines=result.optJSONArray(field);if(lines!=null)for(int i=0;i<lines.length();i++)text("⚠ "+lines.optString(i));
  }
  button("مراجعة بشرية وحفظ كمسودة",()->{
   if(!key.equals(advisorScope())||pendingRoutine!=preview){status.setText("تغيّرت الاستشارة؛ أعد إنشاء المسودة");return;}
   SecureDialogs.show(new AlertDialog.Builder(this).setTitle("تأكيد حفظ مسودة الروتين")
    .setMessage("هل راجعت المنتجات وإصداراتها والتعليمات؟ سيعيد الخادم التحقق من الموافقة والسياق قبل الحفظ. المسودة ليست معتمدة علميًا.")
    .setNegativeButton("إلغاء",null).setPositiveButton("راجعت؛ حفظ المسودة",(d,w)->{
     if(!key.equals(advisorScope())||pendingRoutine!=preview)return;
     task(client->{JSONArray projected=new JSONArray();
      for(int i=0;i<steps.length();i++){
       JSONObject item=steps.getJSONObject(i);
       projected.put(new JSONObject().put("productId",item.getString("productId")).put("productRevision",item.getInt("productRevision"))
        .put("instructions",item.getString("instructions")).put("frequency",item.getString("frequency")));
      }
      JSONObject input=new JSONObject().put("title",result.getString("title")).put("period",result.getString("period"))
       .put("steps",projected).put("notes","مراجعة بشرية لمسودة المستشار، دون اعتماد علمي.").put("expectedRevision",0);
      return client.request("PUT","/v1/customers/"+encode(key.customer)+"/routines/"+encode(id)+"?advisorConsultationId="+encode(key.consultation),input);
     },saved->{if(!key.equals(advisorScope()))return;pendingRoutine=null;pendingRoutineScope=null;pendingRoutineId=null;chat();status.setText("حُفظ الروتين كمسودة غير معتمدة");});
    }).create());
  });
 }
 private void chat(){content.removeAllViews();text("المستشار الذكي");
  final boolean lab=BuildConfig.DEBUG&&role.equals("manager")&&activeCustomerId==null;
  final String rawMode=lab?baseline.route(consultation):null;
  if(lab){
   text(rawMode==null?"الوضع: INTEGRATED":"الوضع: PURE_GPT_BASELINE / "+rawMode.toUpperCase(java.util.Locale.ROOT)+(consultation==null?" (بانتظار تأكيد الخادم)":""));
   if(!baselineModel.isEmpty())text("النموذج المبلّغ من الخادم: "+baselineModel);
   button("حالة الوضع والنموذج، دون تكلفة",()->baselineControl("status",consultation));
  }
  text(activeCustomerId==null?"استشارة عامة غير مرتبطة بعميل":"استشارة مرتبطة بملف العميل وموافقته السحابية");text("المنتجات المختارة: "+selectedProducts.ids().size()+" / 5");for(AdvisorLine message:messages){
   if(message.label()!=null)text(message.label());
   text(message.body());
  }
  showAdvisorRoutine();
  if(pendingAdvisorPhoto!=null&&pendingAdvisorPhoto.usableFor(advisorScope())){
   text("أُرفقت هوية صورة للرسالة التالية. يلزم أن يكون إصدار المنتج موثقًا.");
   button("إزالة مرجع الصورة",()->{pendingAdvisorPhoto=null;chat();});
  }
  EditText question=input("اسأل عن البشرة أو الشعر أو المكونات");question.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
  button("إرسال",()->{
   String typed=question.getText().toString(),clean=typed.trim(),id=consultation,customerId=activeCustomerId;
   if(clean.isEmpty()||(rawMode==null?clean:typed).length()>2000){status.setText("اكتب سؤالًا لا يتجاوز 2000 حرف");return;}
   if(lab&&clean.matches("/baseline (single|multi|integrated|status)")){
    baselineControl(clean.substring(10),id);return;
   }
   String q=rawMode==null?clean:typed;
   boolean includeProducts=selectedProducts.needsSend(id==null);ArrayList<String> products=new ArrayList<>(selectedProducts.ids());
   final AdvisorUiScope.Photo photo=pendingAdvisorPhoto!=null&&pendingAdvisorPhoto.usableFor(advisorScope())?pendingAdvisorPhoto:null;
   if(rawMode!=null&&(!products.isEmpty()||photo!=null)){
    status.setText("GPT الخام للنص الاصطناعي فقط. أزل اختيار المنتجات أو مرجع الصورة، أو ارجع صراحةً إلى INTEGRATED.");return;
   }
   if(photo!=null&&includeProducts&&!products.contains(photo.productId)){status.setText("اختر المنتج المرتبط بالصورة أو أزل مرجع الصورة قبل الإرسال");return;}
   task(client->{
    String target=id;
    if(rawMode!=null&&target==null){
     JSONObject init=baselineRequest(client,rawMode,null);
     target=init.getString("consultationId");
     if(!BaselineSelection.accepts(rawMode,target,init.getJSONObject("baseline").getString("mode"),init.getJSONObject("baseline").optBoolean("control")))
      throw new java.io.IOException("Baseline not confirmed");
     if(!init.getJSONObject("baseline").optBoolean("paidAuthorized"))throw new BaselineWindowClosed();
    }
    JSONObject body=new JSONObject().put("question",q);
    if(includeProducts)body.put("productIds",new JSONArray(products));
    if(target!=null)body.put("consultationId",target);
    if(customerId!=null)body.put("customerId",customerId);
    if(photo!=null)body.put("visionProposalId",photo.proposalId);
    JSONObject result=client.request("/v1/advisor",body);
    if(rawMode!=null&&!target.equals(result.optString("consultationId")))throw new java.io.IOException("Baseline conversation changed");
    return result;
   },result->{
    JSONObject detail=result.optJSONObject("baseline");
    String returnedId=result.getString("consultationId");
    if(rawMode!=null&&(detail==null||!detail.optBoolean("rawText")||!rawMode.equals(detail.optString("mode"))||!rawMode.equals(BaselineSelection.fromId(returnedId)))){
     status.setText("تعذر تأكيد رد GPT الخام؛ لم يُعرض الرد كخط أساس.");return;
    }
    consultation=returnedId;
    if(detail!=null)baselineModel=detail.optString("model","");
    JSONArray returned=result.getJSONArray("productIds");ArrayList<String> confirmed=new ArrayList<>();for(int i=0;i<returned.length();i++)confirmed.add(returned.getString(i));
    selectedProducts.confirmed(confirmed);pendingAdvisorPhoto=null;pendingRoutine=result.optJSONObject("routinePreview");pendingRoutineScope=pendingRoutine==null?null:advisorScope();pendingRoutineId=pendingRoutine==null?null:java.util.UUID.randomUUID().toString();
    messages.add(new AdvisorLine(null,"أنت: "+q));messages.add(rawMode==null?new AdvisorLine(null,"المستشار: "+render(result)):new AdvisorLine("GPT:",result.getString("answer")));
    chat();scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));
   },failure->status.setText(failure instanceof BaselineWindowClosed?"نافذة الاختبار المدفوع غير سارية؛ لم يُرسل السؤال إلى GPT.":error(failure)));});
  button("محادثة جديدة",()->{
   if(rawMode!=null)baseline.restore(rawMode);
   resetAdvisor(null);chat();
  });
 }
 private void resetAdvisor(String id){consultation=id;activeCustomerId=null;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();}
 private JSONObject baselineRequest(AdvisorApi client,String mode,String id)throws Exception{
  JSONObject body=new JSONObject().put("question","/baseline "+mode);
  if(id!=null)body.put("consultationId",id);
  return client.request("/v1/advisor",body);
 }
 private void baselineControl(String command,String id){

  if(!selectedProducts.ids().isEmpty()||pendingAdvisorPhoto!=null){
   status.setText("لم تُرسل بيانات المنتجات أو الصور. ابدأ محادثة عامة نظيفة لتغيير الوضع.");return;
  }
  final String action="status".equals(command)&&id==null&&baseline.selected()!=null?baseline.selected():command;
  task(client->baselineRequest(client,action,id),result->{
   JSONObject detail=result.getJSONObject("baseline");String returnedId=result.isNull("consultationId")?null:result.getString("consultationId");
   String reported=detail.getString("mode");
   if("status".equals(action)){
    String expected=BaselineSelection.fromId(id);
    if(!detail.optBoolean("control")||(id!=null&&!id.equals(returnedId))||!java.util.Objects.equals(expected==null?"integrated":expected,reported)){
     status.setText("تعذر تأكيد حالة الوضع من الخادم");return;
    }
   }else{
    if(!BaselineSelection.accepts(action,returnedId,reported,detail.optBoolean("control"))){status.setText("تعذر تأكيد تغيير الوضع؛ بقيت المحادثة السابقة");return;}
    baseline.restore(action);resetAdvisor(returnedId);
   }
   baselineModel=detail.getString("model");
   String route=detail.getString("route");
   String window=detail.optBoolean("paidAuthorized")?"نافذة الاختبار سارية؛ يبقى فحص الميزانية إلزاميًا.":"نافذة الاختبار المدفوع منتهية أو غير متاحة.";
   messages.add(new AdvisorLine("حالة الاختبار (دون استدعاء GPT):",route+" / "+baselineModel+"\n"+window));chat();
  });
 }
 private void products(){button("المعرفة المحفوظة دون اتصال",offline::show);button("تحديث المنتجات المحفوظة وإزالة غير المعتمد",()->task(this::syncKnowledge,response->status.setText("اكتمل تحديث المنتجات المحفوظة: "+response.optInt("updated")+"؛ أُزيل غير المتاح أو غير المعتمد: "+response.optInt("invalidated"))));if(role.equals("manager"))button("استيراد منتجات من ملف Excel",productImport::show);text("ابحث باسم المنتج أو اكتب الباركود");EditText query=input("اسم المنتج أو الباركود");button("بحث",()->{String q=query.getText().toString().trim();if(q.isEmpty()||q.length()>120)return;task(client->client.request("/v1/products?q="+encode(q),null),result->{content.removeAllViews();products();JSONArray rows=result.getJSONArray("products");if(rows.length()==0)text("لم يتم العثور على منتجات موثقة");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id");button(row.optString("name")+" — "+row.optString("brand"),()->product(id));}});});}
 private void product(String id){task(client->{JSONObject response=client.request("/v1/products/"+encode(id),null);synchronized(SessionStore.LOCK){SessionStore.Record stored=sessions.load();if(stored!=null&&stored.token.equals(client.sessionToken()))try{knowledge.cacheProduct(response.getJSONObject("product"));}catch(Exception cacheUnavailable){/* Online product remains authoritative; cache errors do not fabricate data. */}}return response;},result->{content.removeAllViews();JSONObject p=result.getJSONObject("product");text(p.optString("name"));text("العلامة: "+p.optString("brand")+"\nالإصدار: "+p.optString("variant")+"\nالباركود: "+p.optString("barcode")+"\nحالة المراجعة: "+p.optString("review_status"));text("المكونات: "+p.optString("ingredients_json","غير متاحة"));Button choice=button(selectedProducts.ids().contains(id)?"إزالة من الاستشارة":"اختيار للاستشارة",()->{});choice.setOnClickListener(v->{if(busy)return;if(!p.optString("review_status").equals("verified")){status.setText("وثّق هوية المنتج ومكوناته قبل اختياره للاستشارة");return;}if(!selectedProducts.toggle(id)){status.setText("الحد الأقصى خمسة منتجات");return;}choice.setText(selectedProducts.ids().contains(id)?"إزالة من الاستشارة":"اختيار للاستشارة");status.setText("تم تحديث منتجات الاستشارة");});if(role.equals("manager")&&p.optString("review_status").equals("draft")){button("مراجعة هوية المنتج ومكوناته",()->reviewProduct(id,p));}if(role.equals("manager"))button("صور العبوة وقراءة الملصق",()->vision.show(id,p.optInt("revision"),p.optString("name")));button("التوفر المحلي والدفعات",()->inventory.showAvailability(id));button("العودة للبحث",()->{content.removeAllViews();products();});});}
 private void reviewProduct(String id,JSONObject product){
  SecureDialogs.show(new AlertDialog.Builder(this).setTitle("مراجعة بيانات المنتج").setMessage("تحقق يدويًا من اسم المنتج والعلامة والإصدار والباركود وقائمة INCI. توثيق البيانات لا يعني اعتماد الفعالية أو السلامة العلمية للتركيبة.").setNegativeButton("إلغاء",null).setNeutralButton("رفض البيانات",(d,w)->task(client->client.request("/v1/products/"+encode(id)+"/review",new JSONObject().put("status","rejected").put("revision",product.getInt("revision"))),r->product(id))).setPositiveButton("راجعت الهوية والمكونات؛ توثيق",(d,w)->{if(product.isNull("ingredients_json")||product.optString("ingredients_json").equals("[]")){status.setText("أكمل قائمة المكونات المقروءة قبل التوثيق");return;}task(client->client.request("/v1/products/"+encode(id)+"/review",new JSONObject().put("status","verified").put("revision",product.getInt("revision"))),r->product(id));}).create());
 }
 private void history(String before){task(client->client.request("/v1/consultations"+(before==null?"":"?before="+encode(before)),null),result->{content.removeAllViews();text("استشاراتي المصرح بها");JSONArray rows=result.getJSONArray("consultations");if(rows.length()==0)text("لا توجد محادثات متاحة");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id");button(row.optString("created_at")+"\n"+id,()->openConversation(id));}String next=result.isNull("nextCursor")?null:result.optString("nextCursor",null);if(next!=null)button("محادثات أقدم",()->history(next));});}
 private void openConversation(String id){task(client->client.request("/v1/consultations/"+encode(id),null),result->{JSONObject c=result.getJSONObject("consultation");String customerId=c.isNull("customer_id")?null:c.getString("customer_id");if(customerId!=null&&!role.equals("manager")){status.setText("لا تسمح صلاحيتك بمحادثة عميل");return;}consultation=id;activeCustomerId=customerId;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();JSONArray ids=new JSONArray(c.optString("product_ids_json","[]"));ArrayList<String> confirmed=new ArrayList<>();for(int i=0;i<ids.length();i++)confirmed.add(ids.getString(i));selectedProducts.confirmed(confirmed);
  JSONArray rows=result.getJSONArray("messages");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String body=row.getString("body");if(row.getString("role").equals("assistant")){try{JSONObject stored=new JSONObject(body);if(BuildConfig.DEBUG&&BaselineSelection.fromId(id)!=null){messages.add(new AdvisorLine("GPT:",stored.getString("answer")));continue;}body=render(stored);}catch(JSONException ignored){body="تعذر قراءة الرسالة المحفوظة";}}messages.add(new AdvisorLine(null,(row.getString("role").equals("user")?"أنت: ":"المستشار: ")+body));}navigation.setSelection(0);chat();if(!result.isNull("nextCursor"))status.setText("تُعرض آخر 100 رسالة؛ قد توجد رسائل أقدم");});}
 private void customers(){button("إنشاء ملف عميل",customerProfiles::create);text("البحث عن العميل برقم الهاتف الكامل");EditText phone=input("رقم الهاتف");phone.setInputType(InputType.TYPE_CLASS_PHONE);button("بحث",()->task(client->client.request("/v1/customers?phone="+encode(phone.getText().toString().trim()),null),result->{JSONArray rows=result.getJSONArray("customers");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id");button(row.getString("name"),()->customer(id));}if(rows.length()==0)text("لا يوجد عميل مطابق");}));}
 private void customer(String id){task(client->client.request("/v1/customers/"+encode(id),null),result->{content.removeAllViews();JSONObject c=result.getJSONObject("customer");text(c.optString("name"));button("تعديل الملف التجميلي وبيانات التواصل",()->customerProfiles.edit(id));text("الهاتف: "+c.optString("phone"));text("الملف التجميلي: "+c.optString("cosmetic_profile_json"));if(c.optInt("cloud_ai_consent")==1)button("بدء استشارة مرتبطة بهذا العميل",()->{consultation=null;activeCustomerId=id;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();navigation.setSelection(0);chat();});button("حذف بيانات العميل نهائيًا",()->eraseCustomer(id));button("ذاكرة العميل وتصحيح المعلومات",()->customerMemory.show(id));button("مسودات روتين العميل",()->routines.show(id,null));if(c.optInt("contact_consent")==1)button("إعداد متابعة وWhatsApp",()->outbox.create(id,c.optString("name"),c.optString("phone")));boolean granted=c.optInt("cloud_ai_consent")==1;text("الموافقة المستقلة للذكاء السحابي: "+(granted?"ممنوحة":"غير ممنوحة"));button(granted?"سحب الموافقة السحابية":"تسجيل موافقة العميل السحابية",()->new AlertDialog.Builder(this).setTitle("موافقة العميل المستقلة").setMessage(granted?"سيُمنع استخدام بيانات العميل في الاستدلال السحابي واسترجاع المحادثات المرتبطة به.":"سجّل الموافقة فقط بعد موافقة العميل الصريحة على معالجة بياناته التجميلية لدى مزود الذكاء السحابي. موافقة التواصل منفصلة.").setNegativeButton("إلغاء",null).setPositiveButton("تأكيد",(d,w)->task(client->client.request("PUT","/v1/customers/"+encode(id)+"/cloud-ai-consent",new JSONObject().put("granted",!granted)),r->{if(granted&&id.equals(activeCustomerId)){consultation=null;activeCustomerId=null;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();}customer(id);})).show());});}
 private void eraseCustomer(String id){task(client->client.request("/v1/customers/"+encode(id)+"/erasure-preview",null),preview->{
  LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(24,16,24,16);TextView warning=new TextView(this);warning.setText("حذف نهائي للملف والذاكرة والاستشارات والروتين والمتابعات المرتبطة بالعميل، عبر جميع الموظفين. تبقى سجلات الأمان المنزوعة التعريف والنسخ الاحتياطية والنسخ لدى المزود أو WhatsApp خارج هذه العملية. لا يمكن التراجع.\nالسجلات: "+preview.getJSONObject("counts").toString());form.addView(warning);
  EditText password=new EditText(this);password.setHint("كلمة مرور المدير الحالية");password.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);password.setSaveEnabled(false);password.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);form.addView(password);CheckBox confirmed=new CheckBox(this);confirmed.setText("أؤكد هوية العميل وأوافق على الحذف النهائي");form.addView(confirmed);
  AlertDialog dialog=new AlertDialog.Builder(this).setTitle("حذف بيانات العميل نهائيًا").setView(form).setNegativeButton("إلغاء",null).setPositiveButton("حذف نهائي",null).create();dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{if(busy)return;if(!confirmed.isChecked()||!AuthInput.password(password.getText().toString())){status.setText("أكمل تأكيد الحذف وكلمة مرور المدير");return;}String pass=password.getText().toString();password.setText("");task(client->client.request("DELETE","/v1/customers/"+encode(id),new JSONObject().put("confirmed",true).put("managerPassword",pass).put("expectedSnapshot",preview.getString("expectedSnapshot"))),deleted->{dialog.dismiss();consultation=null;activeCustomerId=null;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();content.removeAllViews();text("حُذفت بيانات العميل المرتبطة محليًا بالخادم؛ راجع حدود الاحتفاظ المذكورة");customers();});}));SecureDialogs.show(dialog);
 });}
 private void staff(){task(client->client.request("/v1/staff",null),result->{content.removeAllViews();text("الموظفون والصلاحيات");JSONArray rows=result.getJSONArray("staff");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id");text(id+" — "+row.optString("role")+" — "+(row.optInt("active")==1?"نشط":"معطل"));if(row.optString("role").equals("employee")&&row.optInt("active")==1)button("تعيين بيانات دخول الموظف",()->auth.showStaffCredentials(id));}button("إضافة موظف",()->new AlertDialog.Builder(this).setMessage("إضافة حساب موظف جديد؟").setNegativeButton("إلغاء",null).setPositiveButton("إضافة",(d,w)->task(client->client.request("/v1/staff",new JSONObject()),r->staff())).show());});}
 private void settings(){button("تغيير كلمة المرور وتأمين الجلسات",auth::showChangePassword);text("بيئة الاختبار الخاصة\n"+BASE);text("الذكاء سحابي ويتطلب الإنترنت. هذه النسخة لا تحفظ ملفات العملاء أو المحادثات دون اتصال.");if(role.equals("manager"))button("حالة اتصال الذكاء",()->task(client->client.request("/v1/runtime/ai",null),result->text(result.toString(2))));if(role.equals("manager"))button("تشخيص حدود تكلفة الطلب قبل الاستدعاء",()->task(client->client.request("/v1/runtime/ai-request-budget",null),result->text("تشخيص للقراءة فقط؛ لا يفعّل الذكاء ولا يصرف الرصيد\n"+result.toString(2))));if(role.equals("manager"))button("التشخيص المالي: الإنفاق والرصيد والحجوزات",()->task(client->{
  try{return client.request("/v1/runtime/ai-financial-diagnostics",null);}
  catch(AdvisorApi.ApiException e){if(e.status!=404)throw e;return client.request("/v1/runtime/ai-budget",null);}
 },this::showFinancialDiagnostics));button("تسجيل الخروج وإلغاء الجلسة",()->task(client->{synchronized(SessionStore.LOCK){AdvisorApi latest=freshSession(client);JSONObject response=latest.request("DELETE","/v1/session",null);sessions.clearIfToken(latest.sessionToken());return response;}},result->{clearSession();status.setText("تم إلغاء الجلسة وتسجيل الخروج");}));}
 private void showFinancialDiagnostics(JSONObject data){
  JSONObject life=data.optJSONObject("lifetime"),month=data.optJSONObject("monthly"),provider=data.optJSONObject("provider"),window=data.optJSONObject("window");
  if(month==null)month=data.optJSONObject("local");
  if(life!=null)showBudgetNumbers("الميزانية المحلية غير المتجددة",life);
  if(month!=null)showBudgetNumbers("السجل المحلي لهذا الشهر",month);
  if(provider==null)text("تعذر التحقق من رصيد OpenRouter.");
  else text("OpenRouter: الإنفاق "+money(provider,"usageMicro")+"، المتبقي "+money(provider,"remainingMicro")+"، السقف "+money(provider,"limitMicro"));
  if(!data.isNull("providerUsageMinusLocalMicro")){
   long delta=data.optLong("providerUsageMinusLocalMicro");
   text("فرق المزود عن السجل المحلي: "+(delta<0?"−":"")+FinancialDiagnostics.usd(Math.abs(delta))+"؛ لا يثبت وحده وجود خصم مكرر.");
  }
  if(window!=null){
   String why=FinancialDiagnostics.explain(window.optString("reason"));
   text((why==null?"نافذة الاختبار سارية حسب الخادم؛ الحجز لا يزال مطلوبًا.":why)+"\nوقت انتهاء النافذة (UTC): "+window.optString("expiresAt","غير متاح"));
  }else text("هذه النسخة المنشورة من الخادم تعرض الأرصدة دون سجل الأسباب المفصل.");
  String blocked=FinancialDiagnostics.explain(data.optString("integratedLocalAdmission"));if(blocked!=null)text("فحص حجز الوضع المتكامل: "+blocked);
  if(life!=null&&!life.isNull("uncertainCount"))text("طلبات غير محسومة: "+life.optInt("uncertainCount"));
  JSONArray recent=data.optJSONArray("recent");if(recent!=null)for(int i=0;i<recent.length();i++){
   JSONObject r=recent.optJSONObject(i);if(r!=null)text(r.optString("created_at")+" UTC: "+("settled".equals(r.optString("status"))?"تكلفة مسوّاة "+money(r,"actual_micro"):"حجز لم يُسوّ "+money(r,"reserved_micro")));
  }
 }
 private void showBudgetNumbers(String label,JSONObject value){text(label+": المستهلك "+money(value,"spentMicro")+"، المحجوز "+money(value,"reservedMicro")+"، المتبقي "+money(value,"remainingMicro")+"، السقف "+money(value,"limitMicro"));}
 private static String money(JSONObject value,String field){return FinancialDiagnostics.usd(value.isNull(field)?-1:value.optLong(field,-1));}
 private void clearSession(){generation++;synchronized(SessionStore.LOCK){knowledge.clear();offlineExpiry=0;offlineRevision=-1;}offline.clear();awaitingProductImport=false;if(vision!=null)vision.clear();pendingSavedToken=null;api=null;sessionState=null;role="";baseline.restore(null);baselineModel="";restoredBaselineStaff=null;restoredBaselineMode=null;consultation=null;activeCustomerId=null;messages.clear();selectedProducts.reset();clearAdvisorHandoffs();navigation.setVisibility(View.GONE);auth.showLogin();}
 private JSONObject syncKnowledge(AdvisorApi client)throws Exception{
  ArrayList<String> ids=new ArrayList<>();synchronized(SessionStore.LOCK){SessionStore.Record stored=sessions.load();if(stored==null||!stored.token.equals(client.sessionToken()))throw new AccountChangedException();JSONArray products=knowledge.search("",stored.expiresAt>System.currentTimeMillis()).getJSONArray("products");for(int i=0;i<products.length();i++)ids.add(products.getJSONObject(i).getString("id"));}
  int updated=0,invalidated=0;for(int from=0;from<ids.size();){if(!alive())throw new java.io.InterruptedIOException("Activity closed");int size=Math.min(20,ids.size()-from);boolean completed=false;while(!completed){java.util.List<String> batch=new ArrayList<>(ids.subList(from,from+size));JSONObject response;try{response=client.request("/v1/knowledge/sync",new JSONObject().put("productIds",new JSONArray(batch)));}catch(AdvisorApi.ApiException error){if(error.status==413&&size>1){size=Math.max(1,size/2);continue;}throw error;}synchronized(SessionStore.LOCK){SessionStore.Record stored=sessions.load();if(stored==null||!stored.token.equals(client.sessionToken())||stored.expiresAt<=System.currentTimeMillis())throw new AccountChangedException();knowledge.applySync(response,batch);}updated+=response.getJSONArray("products").length();invalidated+=response.getJSONArray("invalidatedIds").length();from+=size;completed=true;}}
  return new JSONObject().put("updated",updated).put("invalidated",invalidated);
 }
 private boolean offlineAvailable(){return knowledge!=null&&SessionStore.revision()==offlineRevision&&knowledge.authorized(offlineExpiry>System.currentTimeMillis());}
 private void offlineRead(String query,String id,OfflineKnowledgeScreen.Result done){
  if(!alive()||busy)return;busy=true;int current=generation;status.setText("جارٍ قراءة المعرفة المحفوظة…");
  io.execute(()->{try{final JSONObject response;final long readRevision;synchronized(SessionStore.LOCK){SessionStore.Record stored=sessions.load();boolean valid=stored!=null&&stored.expiresAt>System.currentTimeMillis();offlineExpiry=valid?stored.expiresAt:0;offlineRevision=SessionStore.revision();readRevision=offlineRevision;response=id==null?knowledge.search(query,valid):knowledge.detail(id,valid);}
   runOnUiThread(()->{if(!alive()||current!=generation)return;busy=false;if(SessionStore.revision()!=readRevision||!offlineAvailable()){content.removeAllViews();status.setText("انتهت صلاحية العرض المحلي؛ اتصل بالخادم لتجديد الدخول");return;}try{status.setText("معرفة محلية محفوظة؛ لا يوجد استدلال سحابي دون الإنترنت");done.accept(response);}catch(Exception invalid){status.setText("تعذر قراءة المعرفة المحفوظة");}});
  }catch(Exception e){runOnUiThread(()->{if(!alive()||current!=generation)return;busy=false;content.removeAllViews();status.setText("المعرفة المحلية غير متاحة أو انتهت صلاحيتها؛ اتصل بالخادم");});}});
 }
 private void chooseProductImportFile(){
  if(!alive()||busy||!role.equals("manager"))return;awaitingProductImport=true;productImportGeneration=generation;
  android.content.Intent intent=new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT);intent.addCategory(android.content.Intent.CATEGORY_OPENABLE);intent.setType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");intent.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
  try{startActivityForResult(intent,PICK_PRODUCT_XLSX);}catch(android.content.ActivityNotFoundException error){awaitingProductImport=false;status.setText("لا يوجد منتقي مستندات متاح على الجهاز");}
 }
 @Override protected void onActivityResult(int requestCode,int resultCode,android.content.Intent data){
  super.onActivityResult(requestCode,resultCode,data);if(vision!=null&&vision.onActivityResult(requestCode,resultCode,data))return;
  if(requestCode!=PICK_PRODUCT_XLSX)return;boolean expected=awaitingProductImport&&productImportGeneration==generation;awaitingProductImport=false;
  if(resultCode!=RESULT_OK||data==null)return;if(!expected||!alive()||busy||!role.equals("manager")){status.setText("تغيّر سياق الدخول؛ اختر ملف Excel مجددًا من قسم المنتجات");return;}
  android.net.Uri uri=data.getData();if(uri==null||!"content".equals(uri.getScheme())||data.getClipData()!=null&&data.getClipData().getItemCount()>1){status.setText("اختر ملف XLSX واحدًا عبر منتقي المستندات");return;}
  final ProductImportScreen.Prepared[] prepared=new ProductImportScreen.Prepared[1];
  task(client->{prepared[0]=ProductImportScreen.prepare(getContentResolver().openInputStream(uri));return new JSONObject().put("prepared",true);},response->productImport.showPreview(prepared[0]),error->{if(error instanceof AdvisorApi.ApiException)status.setText(error(error));else{String detail=error.getMessage();status.setText("تعذر قراءة ملف XLSX؛ لم تُحفظ منتجات. "+(detail==null?"تحقق من الصيغة والحدود المعروضة":detail.substring(0,Math.min(300,detail.length()))));}});
 }
 @Override protected void onDestroy(){generation++;awaitingProductImport=false;if(vision!=null)vision.close();io.shutdownNow();super.onDestroy();}
}
