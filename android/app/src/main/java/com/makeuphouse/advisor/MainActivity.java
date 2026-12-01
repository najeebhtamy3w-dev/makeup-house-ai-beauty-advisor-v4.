package com.makeuphouse.advisor;
import android.app.Activity;
import android.os.Bundle;
import android.widget.*;
import android.text.InputType;
import android.view.View;
import java.util.concurrent.*;
import org.json.*;
public final class MainActivity extends Activity {
 private final ExecutorService io=Executors.newSingleThreadExecutor();
 private AdvisorApi api; private String consultation;
 private LinearLayout root; private EditText token,question; private TextView status,history; private Button login,send,reset; private ScrollView scroll;
 @Override public void onCreate(Bundle b){super.onCreate(b);
 root=new LinearLayout(this);root.setOrientation(1);root.setPadding(24,48,24,24);root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);setContentView(root);
 TextView title=new TextView(this);title.setText("MAKEUP HOUSE — مستشار الجمال");title.setTextSize(22);root.addView(title);
 status=new TextView(this);status.setText("نسخة اختبار خاصة");root.addView(status);
 token=new EditText(this);token.setHint("رمز جلسة الموظف");token.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);token.setSaveEnabled(false);root.addView(token);
 login=new Button(this);login.setText("اتصال آمن");root.addView(login);
 scroll=new ScrollView(this);history=new TextView(this);history.setTextIsSelectable(true);history.setSaveEnabled(false);scroll.addView(history);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
 question=new EditText(this);question.setHint("اسأل عن البشرة أو الشعر");question.setSaveEnabled(false);root.addView(question);
 send=new Button(this);send.setText("إرسال");send.setEnabled(false);root.addView(send);
 reset=new Button(this);reset.setText("محادثة جديدة");reset.setEnabled(false);root.addView(reset);
 login.setOnClickListener(v->{String t=token.getText().toString().trim();login.setEnabled(false);send.setEnabled(false);reset.setEnabled(false);api=null;consultation=null;history.setText("");io.execute(()->{try{AdvisorApi candidate=new AdvisorApi("https://integration-r2-private-images-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev",t);JSONObject s=candidate.session();runOnUiThread(()->{api=candidate;token.setText("");status.setText("متصل: "+s.optString("role"));login.setEnabled(true);send.setEnabled(true);reset.setEnabled(true);});}catch(Exception e){runOnUiThread(()->{status.setText("تعذر تسجيل الدخول");login.setEnabled(true);});}});});
 reset.setOnClickListener(v->{consultation=null;history.setText("");});
 send.setOnClickListener(v->{String q=question.getText().toString().trim();if(api==null||q.isEmpty()||q.length()>2000)return;AdvisorApi client=api;String id=consultation;send.setEnabled(false);reset.setEnabled(false);login.setEnabled(false);status.setText("جاري الاستشارة…");io.execute(()->{try{JSONObject a=client.ask(q,id);String answer=a.getString("answer");String next=a.getString("consultationId");StringBuilder rendered=new StringBuilder(answer);JSONArray claims=a.optJSONArray("claims");if(claims!=null)for(int i=0;i<claims.length();i++){JSONObject claim=claims.optJSONObject(i);if(claim!=null)rendered.append("\n• ").append(claim.optString("text"));}JSONArray limits=a.optJSONArray("limitations");if(limits!=null)for(int i=0;i<limits.length();i++)rendered.append("\n⚠ ").append(limits.optString(i));runOnUiThread(()->{consultation=next;history.append("\nأنت: "+q+"\nالمستشار: "+rendered+"\n");question.setText("");status.setText("متصل");scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));});}catch(Exception e){runOnUiThread(()->status.setText("تعذر الاستشارة: "+(e.getMessage()!=null&&e.getMessage().matches("HTTP [0-9]{3}")?e.getMessage():"خطأ اتصال")));}finally{runOnUiThread(()->{send.setEnabled(true);reset.setEnabled(true);login.setEnabled(true);});}});});
 }
 @Override protected void onDestroy(){io.shutdownNow();super.onDestroy();}
}
