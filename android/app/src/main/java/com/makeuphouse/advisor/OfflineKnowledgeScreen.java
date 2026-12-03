package com.makeuphouse.advisor;

import android.app.Activity;
import android.widget.*;
import java.text.DateFormat;
import java.util.Date;
import org.json.*;

/** Read-only offline product snapshots. Host performs IO, then dispatches results on UI. */
final class OfflineKnowledgeScreen {
 interface Result {void accept(JSONObject response)throws Exception;}
 interface Host {
  boolean authorized();boolean busy();
  void search(String query,Result result);
  void detail(String id,Result result);
 }
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;private int generation;
 OfflineKnowledgeScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private boolean permitted(){if(!host.authorized()){content.removeAllViews();status.setText("انتهت صلاحية العرض المحلي أو تغيّر وقت الجهاز؛ اتصل بالخادم لتجديد الدخول");return false;}return !activity.isFinishing()&&!activity.isDestroyed();}
 private void text(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(16);v.setPadding(8,8,8,8);v.setSaveEnabled(false);content.addView(v);}
 private void button(String value,Runnable action){Button b=new Button(activity);b.setText(value);b.setOnClickListener(v->{if(!host.busy()&&permitted())action.run();});content.addView(b);}
 private String date(long at){return DateFormat.getDateTimeInstance(DateFormat.MEDIUM,DateFormat.SHORT).format(new Date(at));}
 private void notice(){text("معرفة منتجات محفوظة — عرض دون اتصال");text("نسخة محلية قديمة من بيانات موثقة وقت حفظها. قد تكون التركيبة أو المراجعة قد تغيّرت. لا تثبت التوفر أو الملاءمة أو السلامة، ولا تستخدمها لتوصية جديدة. GPT والتحليل السحابي لا يعملان دون الإنترنت.");}
 void show(){if(!permitted())return;int current=++generation;content.removeAllViews();notice();EditText query=new EditText(activity);query.setHint("اسم المنتج أو الباركود");query.setSingleLine(true);query.setSaveEnabled(false);query.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(120)});content.addView(query);button("بحث في المعرفة المحفوظة",()->load(query.getText().toString(),current));load("",current);}
 private void load(String query,int current){host.search(query,response->{if(current!=generation||!permitted())return;if(!response.optBoolean("offline",false))throw new JSONException("Invalid local knowledge response");JSONArray rows=response.getJSONArray("products");if(rows.length()>100)throw new JSONException("Invalid local knowledge count");content.removeAllViews();notice();EditText filter=new EditText(activity);filter.setHint("اسم المنتج أو الباركود");filter.setText(query);filter.setSingleLine(true);filter.setSaveEnabled(false);filter.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(120)});content.addView(filter);button("بحث في المعرفة المحفوظة",()->load(filter.getText().toString(),current));if(rows.length()==0)text("لا توجد منتجات مطابقة محفوظة على هذا الجهاز");for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);String id=row.getString("id");text("حُفظت البيانات: "+date(row.getLong("cachedAt")));button(row.getString("name")+" — "+(row.isNull("brand")?"":row.getString("brand")),()->detail(id));}button("بحث آخر",this::show);});}
 private void detail(String id){int current=++generation;host.detail(id,response->{if(current!=generation||!permitted())return;if(!response.optBoolean("offline",false))throw new JSONException("Invalid local knowledge response");JSONObject p=response.getJSONObject("product");if(!id.equals(p.getString("id"))||!"verified".equals(p.getString("review_status")))throw new JSONException("Invalid cached product");content.removeAllViews();notice();text(p.getString("name"));text("آخر حفظ: "+date(response.getLong("cachedAt"))+"\nإصدار البيانات المحفوظة: "+p.getLong("revision"));text("العلامة: "+(p.isNull("brand")?"غير مسجلة":p.getString("brand"))+"\nالإصدار: "+(p.isNull("variant")?"غير مسجل":p.getString("variant"))+"\nالباركود: "+(p.isNull("barcode")?"غير مسجل":p.getString("barcode")));if(p.isNull("ingredients_json"))text("قائمة المكونات غير متاحة في النسخة المحفوظة");else{JSONArray ingredients=new JSONArray(p.getString("ingredients_json"));text("المكونات المسجلة وقت الحفظ:");for(int i=0;i<ingredients.length();i++)text(ingredients.getString(i));}button("العودة للمعرفة المحفوظة",this::show);});}
 void clear(){generation++;}
}
