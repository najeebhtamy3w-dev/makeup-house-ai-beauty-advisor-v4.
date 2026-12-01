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
 @Override public void onCreate(Bundle b){super.onCreate(b);getWindow().setFlags(8192,8192);
 setContentView(R.layout.activity_main);
 root=findViewById(R.id.root);status=findViewById(R.id.status);token=findViewById(R.id.token);login=findViewById(R.id.login);scroll=findViewById(R.id.scroll);history=findViewById(R.id.history);question=findViewById(R.id.question);send=findViewById(R.id.send);reset=findViewById(R.id.reset);
 login.setOnClickListener(v->{String t=token.getText().toString().trim();login.setEnabled(false);send.setEnabled(false);reset.setEnabled(false);api=null;consultation=null;history.setText("");io.execute(()->{try{AdvisorApi candidate=new AdvisorApi("https://integration-r2-private-images-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev",t);JSONObject s=candidate.session();runOnUiThread(()->{api=candidate;token.setText("");status.setText("متصل: "+s.optString("role"));login.setEnabled(true);send.setEnabled(true);reset.setEnabled(true);});}catch(Exception e){runOnUiThread(()->{status.setText("تعذر تسجيل الدخول");login.setEnabled(true);});}});});
 reset.setOnClickListener(v->{consultation=null;history.setText("");});
 send.setOnClickListener(v->{String q=question.getText().toString().trim();if(api==null||q.isEmpty()||q.length()>2000)return;AdvisorApi client=api;String id=consultation;send.setEnabled(false);reset.setEnabled(false);login.setEnabled(false);status.setText("جاري الاستشارة…");io.execute(()->{try{JSONObject a=client.ask(q,id);String answer=a.getString("answer");String next=a.getString("consultationId");StringBuilder rendered=new StringBuilder(answer);JSONArray claims=a.optJSONArray("claims");if(claims!=null)for(int i=0;i<claims.length();i++){JSONObject claim=claims.optJSONObject(i);if(claim!=null)rendered.append("\n• ").append(claim.optString("text"));}JSONArray limits=a.optJSONArray("limitations");if(limits!=null)for(int i=0;i<limits.length();i++)rendered.append("\n⚠ ").append(limits.optString(i));runOnUiThread(()->{consultation=next;history.append("\nأنت: "+q+"\nالمستشار: "+rendered+"\n");question.setText("");status.setText("متصل");scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));});}catch(Exception e){runOnUiThread(()->status.setText("تعذر الاستشارة: "+(e.getMessage()!=null&&e.getMessage().matches("HTTP [0-9]{3}")?e.getMessage():"خطأ اتصال")));}finally{runOnUiThread(()->{send.setEnabled(true);reset.setEnabled(true);login.setEnabled(true);});}});});
 }
 @Override protected void onDestroy(){io.shutdownNow();super.onDestroy();}
}
