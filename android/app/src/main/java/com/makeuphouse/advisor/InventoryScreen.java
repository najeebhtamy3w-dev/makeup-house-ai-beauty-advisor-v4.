package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.widget.*;
import java.util.UUID;
import org.json.*;

/** Inventory UI delegates authenticated I/O and lifecycle checks to the host. */
final class InventoryScreen {
 interface Result {void accept(JSONObject response)throws Exception;}
 interface Host {void request(String method,String path,JSONObject body,Result result);boolean busy();boolean manager();}
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 InventoryScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private static String path(String product){return "/v1/products/"+android.net.Uri.encode(product);}
 private TextView text(String message){TextView view=new TextView(activity);view.setText(message);view.setTextSize(16);view.setTextColor(0xff30272a);view.setPadding(8,8,8,8);view.setTextIsSelectable(true);view.setSaveEnabled(false);content.addView(view);return view;}
 private void button(String label,Runnable action){Button button=new Button(activity);button.setText(label);button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff70263e));button.setTextColor(0xffffffff);button.setOnClickListener(v->{if(!host.busy())action.run();});content.addView(button);}
 static String summary(JSONObject stock){
  String label;switch(stock.optString("status")){case "available":label="متوفر حسب سجل الدفعات: "+stock.optLong("availableQuantity")+" وحدة";break;case "unavailable":label="لا توجد كمية صالحة مسجلة";break;default:label="التوفر غير مؤكد";}
  return label+"\nتاريخ التحقق: "+stock.optString("asOf")+" — توقيت عدن\nالكمية المنتهية: "+stock.optLong("expiredQuantity")+"\nمجهولة الانتهاء: "+stock.optLong("unknownExpiryQuantity")+"\nتحتاج تأكيد إصدار المنتج: "+stock.optLong("staleQuantity")+"\nالتوفر لا يثبت الملاءمة أو السلامة التجميلية.";
 }
 void showAvailability(String product){host.request("GET",path(product)+"/availability",null,response->{content.removeAllViews();text("التوفر المحلي");text(summary(response.getJSONObject("availability")));if(host.manager())button("إدارة الدفعات والانتهاء",()->showBatches(product,null));});}
 void showBatches(String product,String before){
  host.request("GET",path(product)+"/batches"+(before==null?"":"?before="+android.net.Uri.encode(before)),null,response->{
   content.removeAllViews();JSONObject availability=response.getJSONObject("availability");text("دفعات المنتج");text(summary(availability));int productRevision=availability.getInt("productRevision");
   button("إضافة دفعة بعد التحقق اليدوي",()->edit(product,productRevision,null));
   JSONArray rows=response.getJSONArray("batches");if(rows.length()==0)text("لا توجد دفعات مسجلة");
   for(int i=0;i<rows.length();i++){JSONObject batch=rows.getJSONObject(i);button(batch.optString("label")+" — "+batch.optLong("quantity")+" وحدة\nالانتهاء: "+(batch.isNull("expires_on")?"غير معلوم":batch.optString("expires_on")),()->edit(product,productRevision,batch));}
   String next=response.isNull("nextCursor")?null:response.optString("nextCursor",null);if(next!=null)button("دفعات أقدم",()->showBatches(product,next));
  });
 }
 private EditText field(LinearLayout form,String hint,String value,int type){EditText field=new EditText(activity);field.setHint(hint);field.setText(value);field.setInputType(type);field.setSaveEnabled(false);form.addView(field);return field;}
 private void edit(String product,int productRevision,JSONObject batch){
  if(!host.manager()||host.busy())return;
  String id=batch==null?UUID.randomUUID().toString():batch.optString("id");int expected=batch==null?0:batch.optInt("revision");
  LinearLayout form=new LinearLayout(activity);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(24,12,24,12);form.setLayoutDirection(android.view.View.LAYOUT_DIRECTION_RTL);
  TextView instructions=new TextView(activity);instructions.setText("أدخل العدد الكلي الحالي في هذه الدفعة بعد التحقق اليدوي. اترك تاريخ الانتهاء فارغًا إذا لم يكن معلومًا.");form.addView(instructions);
  if(batch!=null&&batch.optInt("product_revision")!=productRevision){TextView warning=new TextView(activity);warning.setText("إصدار المنتج تغير؛ الحفظ يؤكد جرد الدفعة وربطها بالإصدار الحالي.");form.addView(warning);}
  EditText label=field(form,"رمز الدفعة / التشغيلة",batch==null?"":batch.optString("label"),InputType.TYPE_CLASS_TEXT);
  EditText quantity=field(form,"العدد الكلي الحالي",batch==null?"":String.valueOf(batch.optLong("quantity")),InputType.TYPE_CLASS_NUMBER);
  EditText expiry=field(form,"تاريخ الانتهاء YYYY-MM-DD",batch==null||batch.isNull("expires_on")?"":batch.optString("expires_on"),InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle(batch==null?"تسجيل دفعة":"تحديث جرد الدفعة").setView(form).setNegativeButton("إلغاء",null).setPositiveButton("تأكيد وحفظ",null).create();
  dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
   if(host.busy())return;
   String date;
   try{date=InventoryExpiryInput.parse(expiry.getText().toString());}
   catch(IllegalArgumentException invalid){expiry.setError("أدخل تاريخ انتهاء ميلاديًا صحيحًا (YYYY-MM-DD)، أو اتركه فارغًا إن كان غير معلوم");return;}
   try{long count=Long.parseLong(quantity.getText().toString().trim());String lot=label.getText().toString().trim();
    if(count<0||count>1000000||lot.isEmpty()||lot.length()>80)throw new IllegalArgumentException();
    JSONObject body=new JSONObject().put("label",lot).put("quantity",count).put("expiryDate",date==null?JSONObject.NULL:date).put("productRevision",productRevision).put("expectedRevision",expected);
    host.request("PUT",path(product)+"/batches/"+android.net.Uri.encode(id),body,response->{dialog.dismiss();showBatches(product,null);});
   }catch(Exception invalid){quantity.setError("تحقق من الكمية ورمز الدفعة");}
  }));SecureDialogs.show(dialog);
 }
}
