package com.makeuphouse.advisor;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.*;
import android.media.ExifInterface;
import android.net.Uri;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.util.*;
import org.json.*;

/** Product packaging only. A private upload is never presented as completed AI analysis. */
final class VisionScreen {
 static final int PICK_PRODUCT_IMAGES=4103;
 interface Request {JSONObject run(AdvisorApi client)throws Exception;}
 interface Result {void accept(JSONObject response)throws Exception;}
 interface Failure {void accept(Exception error);}
 interface Host {void perform(Request request,Result result,Failure failure);boolean busy();boolean manager();void productDetails(String productId);AdvisorUiScope.Key advisorScope();void reusePhoto(AdvisorUiScope.Photo photo);}
 private final Activity activity;private final LinearLayout content;private final TextView status;private final Host host;
 private AdvisorUiScope.Key advisorScope;
 private String productId,productName,pickerProduct,proposalId;private int productRevision,pickerRevision;private long contextVersion;
 private List<PreparedImage> selected=new ArrayList<>();
 private final java.util.concurrent.ExecutorService barcodeWorker=java.util.concurrent.Executors.newSingleThreadExecutor();private LocalBarcodeReader.Scan barcodeScan;private String barcodeCandidate;
 private static final class PreparedImage {
  final byte[] bytes;final Bitmap preview;final int width,height;String uploadedId;
  PreparedImage(byte[] bytes,Bitmap preview,int width,int height){this.bytes=bytes;this.preview=preview;this.width=width;this.height=height;}
 }
 VisionScreen(Activity activity,LinearLayout content,TextView status,Host host){this.activity=activity;this.content=content;this.status=status;this.host=host;}
 private static String path(String id){return "/v1/products/"+Uri.encode(id);}
 private boolean current(String id,long version){return productId!=null&&productId.equals(id)&&contextVersion==version&&java.util.Objects.equals(advisorScope,host.advisorScope());}
 private TextView text(String value){TextView v=new TextView(activity);v.setText(value);v.setTextSize(16);v.setTextColor(0xff30272a);v.setPadding(8,8,8,8);v.setSaveEnabled(false);v.setTextIsSelectable(true);content.addView(v);return v;}
 private Button button(String label,Runnable action){Button v=new Button(activity);v.setText(label);v.setTextColor(0xffffffff);v.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff70263e));v.setOnClickListener(view->{if(!host.busy())action.run();});content.addView(v);return v;}
 private CheckBox check(String label){CheckBox v=new CheckBox(activity);v.setText(label);v.setSaveEnabled(false);content.addView(v);return v;}
 private EditText field(String hint,String value,int max,boolean multiline){EditText v=new EditText(activity);v.setHint(hint);v.setText(value);v.setSaveEnabled(false);v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);v.setInputType(InputType.TYPE_CLASS_TEXT|(multiline?InputType.TYPE_TEXT_FLAG_MULTI_LINE:InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));v.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});if(multiline)v.setMinLines(3);else v.setSingleLine(true);content.addView(v);return v;}
 void clear(){if(barcodeScan!=null)barcodeScan.close();barcodeScan=null;barcodeCandidate=null;contextVersion++;advisorScope=null;productId=null;productName=null;proposalId=null;pickerProduct=null;productRevision=0;selected=new ArrayList<>();}
 void close(){clear();barcodeWorker.shutdownNow();}
 void show(String id,int revision,String name){
  if(!host.manager()){status.setText("رفع صور المنتجات ومراجعة الهوية متاحان للمدير فقط");return;}
  if(id==null||!id.matches("[A-Za-z0-9_-]{1,80}")||revision<1){status.setText("هوية المنتج أو إصداره غير متاح");return;}
  AdvisorUiScope.Key active=host.advisorScope();if(!id.equals(productId)||revision!=productRevision||!java.util.Objects.equals(advisorScope,active)){clear();advisorScope=active;productId=id;productRevision=revision;productName=name;}
  showSelection();
 }
 private void showSelection(){
  if(productId==null)return;content.removeAllViews();text("صور العبوة وقراءة الملصق");text(productName+"\nإصدار المنتج: "+productRevision);
  text("اختر صور عبوة منتج واحد فقط، دون أشخاص أو بيانات عميل. تُزال البيانات الوصفية ويُعاد ترميز الصورة بصيغة JPEG مع إبقاء أبعادها؛ راجع المعاينة قبل الرفع. الحد: 3 صور، 2MB للصورة بعد المعالجة، و4MB للمجموعة. تُحذف ملفات التقاط الكاميرا المؤقتة بعد التحضير؛ تبقى معاينة الصور في الذاكرة حتى مغادرة السياق.");
  text("الرفع يخزن صورة خاصة مرتبطة بهذا المنتج في الخادم. نجاح الرفع لا يعني أن الذكاء البصري حلّل الصورة. التحليل السحابي يتطلب تفعيل الرؤية والتحقق من النموذج والميزانية في الخادم.");
  button("تصوير عبوة المنتج بالكاميرا",this::capture);
  button(selected.isEmpty()?"اختيار صور المنتج":"استبدال مجموعة الصور",this::pick);
  long total=0;int uploaded=0;for(int i=0;i<selected.size();i++){PreparedImage image=selected.get(i);total+=image.bytes.length;if(image.uploadedId!=null)uploaded++;button("قراءة باركود الصورة "+(i+1)+" محليًا",()->scanBarcode(image));ImageView preview=new ImageView(activity);preview.setImageBitmap(image.preview);preview.setAdjustViewBounds(true);preview.setMaxHeight(360);preview.setContentDescription("معاينة الصورة التي سترفع فعليًا — "+(i+1));content.addView(preview,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT));text("الصورة "+(i+1)+": "+image.width+" × "+image.height+" — "+(image.bytes.length/1024)+"KB\n"+(image.uploadedId==null?"لم تُرفع بعد":"رُفعت إلى التخزين الخاص"));}
  if(barcodeCandidate!=null){text("باركود مقروء محليًا — مرشح هوية غير معتمد: "+barcodeCandidate);button("البحث عن مرشح الهوية في الكتالوج",this::searchBarcode);}
  if(!selected.isEmpty()){
   text("الحجم الإجمالي: "+(total/1024)+"KB");CheckBox productOnly=check("أؤكد أن جميع الصور تخص عبوة هذا المنتج وحده، وهي واضحة وخالية من الأشخاص والبيانات الشخصية");
   if(uploaded<selected.size())button("رفع الصور المحددة إلى التخزين الخاص",()->{if(!productOnly.isChecked()){status.setText("راجع الصور وأكد أنها صور عبوة المنتج فقط قبل الرفع");return;}upload();});
   if(uploaded==selected.size())button("تحليل الصور الفعلية سحابيًا",()->{if(!productOnly.isChecked()){status.setText("أكد أن الصور تخص عبوة المنتج فقط قبل التحليل السحابي");return;}confirmAnalysis();});
  }
  if(proposalId!=null)button("عرض حالة آخر طلب تحليل دون إعادة إرساله",()->loadProposal(proposalId));
  button("العودة إلى تفاصيل المنتج",()->host.productDetails(productId));
 }
 private void scanBarcode(PreparedImage image){
  if(productId==null||!selected.contains(image))return;if(barcodeScan!=null)barcodeScan.close();final String id=productId;final long version=contextVersion;status.setText("جارٍ قراءة الباركود محليًا؛ لا تُرسل الصورة إلى الذكاء السحابي");
  barcodeScan=LocalBarcodeReader.read(image.bytes,barcodeWorker,command->new android.os.Handler(android.os.Looper.getMainLooper()).post(command),result->{if(!current(id,version)||!selected.contains(image)||activity.isDestroyed())return;barcodeScan=null;barcodeCandidate=result.status==BarcodeIdentityPolicy.Status.CANDIDATE?result.barcode:null;showSelection();switch(result.status){case CANDIDATE:status.setText("قُرئ باركود صالح حسابيًا؛ تحقق من هوية المنتج قبل اعتماده");break;case NOT_FOUND:status.setText("لم يُعثر على باركود؛ التقط جانب العبوة بوضوح");break;case AMBIGUOUS:status.setText("ظهرت باركودات متعددة؛ صوّر منتجًا واحدًا");break;case BUSY:status.setText("قراءة محلية أخرى قيد التنفيذ؛ انتظر ثم أعد المحاولة");break;default:status.setText("تعذرت قراءة باركود EAN/UPC صالح من الصورة");}});
 }
 private void searchBarcode(){
  if(barcodeCandidate==null||productId==null)return;final String code=barcodeCandidate,id=productId;final long version=contextVersion;
  host.perform(client->client.request("/v1/products?q="+Uri.encode(code),null),response->{if(!current(id,version)||!code.equals(barcodeCandidate))return;content.removeAllViews();text("مرشحو الكتالوج للباركود المقروء؛ لا اعتماد تلقائي للهوية");JSONArray products=response.getJSONArray("products");int matched=0;for(int i=0;i<products.length();i++){JSONObject p=products.getJSONObject(i);if(!code.equals(p.optString("barcode")))continue;matched++;String candidate=p.getString("id");button(p.getString("name")+" — "+p.optString("brand"),()->host.productDetails(candidate));}if(matched==0)text("لا يوجد تطابق باركود مسجل ضمن صلاحيتك؛ لا يُنشأ منتج تخميني");button("العودة للصور",this::showSelection);},error->failure("barcode_lookup",error));
 }
 private void pick(){
  if(productId==null||!host.manager())return;pickerProduct=productId;pickerRevision=productRevision;
  Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("image/*");intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/webp"});intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
  try{activity.startActivityForResult(intent,PICK_PRODUCT_IMAGES);}catch(android.content.ActivityNotFoundException e){pickerProduct=null;status.setText("لا يوجد منتقي صور متاح على الجهاز");}
 }
 private void capture(){
  if(productId==null||!host.manager())return;pickerProduct=productId;pickerRevision=productRevision;
  try{activity.startActivityForResult(new Intent(activity,CameraCaptureActivity.class),CameraCaptureActivity.REQUEST_PRODUCT_PHOTO);}catch(android.content.ActivityNotFoundException e){pickerProduct=null;status.setText("تعذر فتح كاميرا المنتج");}
 }
 private void deleteCapturedImage(Uri uri){
  if(uri!=null&&"content".equals(uri.getScheme())&&(activity.getPackageName()+".camera-files").equals(uri.getAuthority())&&uri.getPath()!=null&&uri.getPath().matches("/product_camera/[a-fA-F0-9-]{36}\\.jpg"))try{activity.getContentResolver().delete(uri,null,null);}catch(RuntimeException ignored){}
 }
 boolean onActivityResult(int requestCode,int resultCode,Intent data){
  boolean cameraResult=requestCode==CameraCaptureActivity.REQUEST_PRODUCT_PHOTO;
  if(requestCode!=PICK_PRODUCT_IMAGES&&!cameraResult)return false;
  String pickedFor=pickerProduct;int revision=pickerRevision;pickerProduct=null;
  if(resultCode!=Activity.RESULT_OK||data==null)return true;
  if(pickedFor==null||!pickedFor.equals(productId)||revision!=productRevision||!java.util.Objects.equals(advisorScope,host.advisorScope())||host.busy()){if(cameraResult)deleteCapturedImage(data.getData());status.setText("تغيّر سياق المنتج؛ اختر الصور مجددًا من تفاصيله");return true;}
  ArrayList<Uri> uris=new ArrayList<>();ClipData clip=data.getClipData();
  if(clip!=null){if(clip.getItemCount()>ImageUploadPolicy.MAX_IMAGES){status.setText("اختر ثلاث صور كحد أقصى");return true;}for(int i=0;i<clip.getItemCount();i++)uris.add(clip.getItemAt(i).getUri());}
  else if(data.getData()!=null)uris.add(data.getData());
  LinkedHashSet<Uri> unique=new LinkedHashSet<>(uris);if(unique.isEmpty()||unique.size()>ImageUploadPolicy.MAX_IMAGES||unique.contains(null)){status.setText("لم تُحدد صور صالحة");return true;}
  for(Uri uri:unique)if(!"content".equals(uri.getScheme())){status.setText("اختر الصور عبر منتقي مستندات الجهاز؛ الروابط الخارجية غير مقبولة");return true;}
  final long version=contextVersion;final List<PreparedImage>[] prepared=new List[]{null};
  host.perform(client->{ArrayList<PreparedImage> images=new ArrayList<>();long total=0;try{for(Uri uri:unique){PreparedImage image=prepare(uri);images.add(image);total+=image.bytes.length;}ImageUploadPolicy.batch(images.size(),total);prepared[0]=images;return new JSONObject().put("count",images.size());}catch(OutOfMemoryError error){throw new IOException("Image decoding exceeds device memory");}finally{if(cameraResult)for(Uri uri:unique)deleteCapturedImage(uri);}},response->{if(!current(pickedFor,version))return;selected=prepared[0];barcodeCandidate=null;proposalId=null;showSelection();status.setText("جُهزت معاينة الصور محليًا؛ لم تُرفع أو تُرسل إلى الذكاء الاصطناعي بعد");},error->{if(cameraResult)for(Uri uri:unique)deleteCapturedImage(uri);failure("prepare",error);});
  return true;
 }
 private PreparedImage prepare(Uri uri)throws Exception{
  byte[] source;try(InputStream in=activity.getContentResolver().openInputStream(uri)){source=ImageUploadPolicy.readBounded(in,ImageUploadPolicy.MAX_SOURCE_BYTES);}
  Bitmap decoded=null,oriented=null,flattened=null;
  try{
   String mime=ImageUploadPolicy.mime(source);if(mime==null)throw new IOException("Unsupported image signature");
   BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(source,0,source.length,bounds);
   if(!mime.equals(bounds.outMimeType)||!ImageUploadPolicy.dimensions(bounds.outWidth,bounds.outHeight))throw new IOException("Image dimensions unavailable");
   BitmapFactory.Options options=new BitmapFactory.Options();options.inPreferredConfig=Bitmap.Config.ARGB_8888;decoded=BitmapFactory.decodeByteArray(source,0,source.length,options);if(decoded==null)throw new IOException("Image cannot be decoded");
   Matrix matrix=new Matrix();int orientation=ExifInterface.ORIENTATION_NORMAL;
   try{orientation=new ExifInterface(new ByteArrayInputStream(source)).getAttributeInt(ExifInterface.TAG_ORIENTATION,ExifInterface.ORIENTATION_NORMAL);}catch(Exception ignored){/* Re-encoding still strips all metadata. */}
   switch(orientation){case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:matrix.setScale(-1,1);break;case ExifInterface.ORIENTATION_ROTATE_180:matrix.setRotate(180);break;case ExifInterface.ORIENTATION_FLIP_VERTICAL:matrix.setScale(1,-1);break;case ExifInterface.ORIENTATION_TRANSPOSE:matrix.setRotate(90);matrix.postScale(-1,1);break;case ExifInterface.ORIENTATION_ROTATE_90:matrix.setRotate(90);break;case ExifInterface.ORIENTATION_TRANSVERSE:matrix.setRotate(-90);matrix.postScale(-1,1);break;case ExifInterface.ORIENTATION_ROTATE_270:matrix.setRotate(-90);break;default:break;}
   oriented=matrix.isIdentity()?decoded:Bitmap.createBitmap(decoded,0,0,decoded.getWidth(),decoded.getHeight(),matrix,true);
   if(oriented!=decoded){decoded.recycle();decoded=null;}
   flattened=Bitmap.createBitmap(oriented.getWidth(),oriented.getHeight(),Bitmap.Config.ARGB_8888);Canvas canvas=new Canvas(flattened);canvas.drawColor(Color.WHITE);canvas.drawBitmap(oriented,0,0,null);
   byte[] encoded=null;for(int quality:new int[]{95,90,85,80}){LimitedOutput out=new LimitedOutput(ImageUploadPolicy.MAX_IMAGE_BYTES);try{if(flattened.compress(Bitmap.CompressFormat.JPEG,quality,out)){encoded=out.bytes();break;}}catch(Exception tooLarge){/* A lower JPEG quality may fit the explicit byte limit; dimensions are unchanged. */}}
   if(encoded==null||!"image/jpeg".equals(ImageUploadPolicy.mime(encoded)))throw new IOException("Encoded image exceeds limit");
   BitmapFactory.Options thumbOptions=new BitmapFactory.Options();thumbOptions.inSampleSize=1;while(Math.max(flattened.getWidth(),flattened.getHeight())/thumbOptions.inSampleSize>320)thumbOptions.inSampleSize*=2;
   Bitmap preview=BitmapFactory.decodeByteArray(encoded,0,encoded.length,thumbOptions);if(preview==null)throw new IOException("Preview unavailable");
   return new PreparedImage(encoded,preview,flattened.getWidth(),flattened.getHeight());
  }finally{Arrays.fill(source,(byte)0);if(flattened!=null&&!flattened.isRecycled())flattened.recycle();if(oriented!=null&&!oriented.isRecycled())oriented.recycle();if(decoded!=null&&!decoded.isRecycled())decoded.recycle();}
 }
 private static final class LimitedOutput extends OutputStream {
  private final int limit;private final ByteArrayOutputStream data=new ByteArrayOutputStream(65536);
  LimitedOutput(int limit){this.limit=limit;}
  @Override public void write(int value)throws IOException{if(data.size()>=limit)throw new IOException("Encoded image too large");data.write(value);}
  @Override public void write(byte[] bytes,int offset,int length)throws IOException{if(length>limit-data.size())throw new IOException("Encoded image too large");data.write(bytes,offset,length);}
  byte[] bytes(){return data.toByteArray();}
 }
 private void upload(){
  if(!java.util.Objects.equals(advisorScope,host.advisorScope())){status.setText("تغيّرت الاستشارة؛ افتح الصور من سياقها مجددًا");return;}
  final String id=productId;final long version=contextVersion;final List<PreparedImage> images=new ArrayList<>(selected);
  host.perform(client->{long total=0;for(PreparedImage image:images)total+=image.bytes.length;ImageUploadPolicy.batch(images.size(),total);for(PreparedImage image:images)if(image.uploadedId==null){JSONObject result=client.uploadProductImage(id,image.bytes,"image/jpeg");String remote=result.getString("id");if(!remote.matches("[A-Za-z0-9_-]{1,80}")||!id.equals(result.getString("productId")))throw new IOException("Invalid image upload response");image.uploadedId=remote;}return new JSONObject().put("uploaded",images.size());},response->{if(!current(id,version))return;showSelection();status.setText("رُفعت الصور إلى التخزين الخاص فقط؛ لم يُجر تحليل سحابي بعد");},error->failure("upload",error));
 }
 private void confirmAnalysis(){
  if(selected.isEmpty()||selected.stream().anyMatch(image->image.uploadedId==null)){status.setText("ارفع الصور المحددة أولًا");return;}
  AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("تأكيد إرسال صور العبوة للتحليل السحابي").setMessage("ستُرسل الصور المحددة فعليًا إلى نموذج الرؤية عبر الخادم، ضمن حدود الميزانية المقررة. النتيجة اقتراح قراءة وهوية فقط، وتتطلب مراجعتك ولا تثبت السلامة أو الفعالية. إذا كانت الرؤية غير مفعلة فلن يظهر استخراج بديل وهمي.").setNegativeButton("إلغاء",null).setPositiveButton("أؤكد أنها صور منتج فقط — تحليل",(d,which)->analyze()).create();SecureDialogs.show(dialog);
 }
 private void analyze(){
  if(productId==null||host.busy()||!java.util.Objects.equals(advisorScope,host.advisorScope()))return;final String id=productId;final long version=contextVersion;
  if(proposalId==null)proposalId=UUID.randomUUID().toString();final String request=proposalId;JSONArray ids=new JSONArray();LinkedHashSet<String> uniqueIds=new LinkedHashSet<>();for(PreparedImage image:selected)if(image.uploadedId!=null)uniqueIds.add(image.uploadedId);for(String imageId:uniqueIds)ids.put(imageId);if(ids.length()==0){status.setText("لا توجد صور مرفوعة لهذا الطلب");return;}
  try{JSONObject body=new JSONObject().put("requestId",request).put("expectedRevision",productRevision).put("imageIds",ids).put("confirmedProductOnly",true);
   if(advisorScope!=null)body.put("consultationId",advisorScope.consultation);
   host.perform(client->client.request(path(id)+"/vision",body),response->{if(!current(id,version))return;if(!request.equals(response.getString("id")))throw new IOException("Invalid vision request response");loadProposal(request);},error->failure("analyze",error));
  }catch(JSONException invalid){status.setText("تعذر تجهيز طلب التحليل");}
 }
 private String proposalScope(){return advisorScope==null?"":"?consultationId="+Uri.encode(advisorScope.consultation);}
 private void loadProposal(String id){
  if(productId==null||id==null||!id.matches("[A-Za-z0-9_-]{1,80}"))return;final String product=productId;final long version=contextVersion;
  final String scopedPath=path(product)+"/vision/"+id+proposalScope();
  host.perform(client->client.request(scopedPath,null),response->{if(!current(product,version))return;JSONObject proposal=response.getJSONObject("proposal");if(!id.equals(proposal.getString("id"))||!product.equals(proposal.getString("productId")))throw new IOException("Invalid proposal identity");proposalId=id;showProposal(proposal);},error->failure("status",error));
 }
 private static String optional(JSONObject object,String key){return object.isNull(key)?"":object.optString(key,"");}
 private void list(String heading,JSONArray values){if(values==null||values.length()==0)return;text(heading);for(int i=0;i<values.length();i++)text("• "+qualityLabel(values.optString(i)));}
 private static String qualityLabel(String value){switch(value){case "blurred":return "الصورة ضبابية";case "glare":return "انعكاس ضوء يحجب النص";case "cropped":return "جزء من العبوة خارج الإطار";case "multiple_products":return "يوجد أكثر من منتج في الصور";case "unreadable_label":return "الملصق غير مقروء";case "identity_uncertain":return "هوية المنتج غير مؤكدة";default:return value;}}
 private void showProposal(JSONObject proposal)throws Exception{
  content.removeAllViews();text("نتيجة قراءة العبوة — تحتاج مراجعة بشرية");String state=proposal.getString("status");text("حالة الطلب: "+state+"\nالنموذج المسجل: "+proposal.optString("model","غير متاح")+"\nالطلب: "+proposal.getString("id"));
  text("القراءة البصرية وبيانات الملصق ليست مراجعة علمية، ولا تثبت فعالية المنتج أو سلامته أو توافره.");
  JSONObject extraction=proposal.optJSONObject("extraction");if(extraction==null){text(state.equals("processing")?"الطلب مسجل قيد المعالجة. حدّث حالته دون إنشاء استدعاء جديد.":"لا توجد نتيجة استخراج معتمدة لهذا الطلب. لا تستخدمه كتأكيد لهوية المنتج.");button("تحديث حالة الطلب نفسه",()->loadProposal(proposalId));button("العودة إلى الصور",this::showSelection);return;}
  JSONObject identity=extraction.getJSONObject("identity"),quality=extraction.getJSONObject("quality");text("وضوح الصورة للاستخراج: "+(quality.optBoolean("usable")?"قابل للمراجعة البشرية":"غير كافٍ للاعتماد"));list("ملاحظات جودة المصدر",quality.optJSONArray("issues"));list("مواضع عدم اليقين",extraction.optJSONArray("uncertainties"));list("تحذيرات مقروءة على الملصق — لا تُعامل كتقييم سلامة كامل",extraction.optJSONArray("warnings"));text("النص المقروء من الصور:\n"+extraction.optString("ocrText"));text("الحجم المقروء: "+(optional(identity,"size").isEmpty()?"لم يُتحقق منه":optional(identity,"size"))+"\nيعرض هنا للمراجعة؛ نموذج بيانات التأكيد الحالي لا يحفظ حقل حجم مستقلًا.");
  if(state.equals("confirmed")){text("تم تأكيد بيانات العبوة بشرّيًا، وحُفظ المنتج كمسودة تحتاج مراجعة علمية مستقلة.");button("عرض تفاصيل المنتج الحالية",()->host.productDetails(productId));offerAdvisorPhoto(proposalId,proposal.getInt("productRevision")+1);return;}
  boolean allowed=state.equals("needs_human_review")&&quality.optBoolean("usable");JSONArray issues=quality.optJSONArray("issues");if(issues!=null)for(int i=0;i<issues.length();i++)if(issues.optString(i).equals("multiple_products")||issues.optString(i).equals("unreadable_label"))allowed=false;
  if(!allowed){text("حُجب تأكيد هذه القراءة. اختر صورًا أوضح لمنتج واحد؛ لن تُعتمد المكونات تلقائيًا.");button("العودة إلى الصور",this::showSelection);return;}
  text("طابق البيانات التالية مع العبوة وصحح أي قراءة غير مؤكدة قبل الحفظ:");
  EditText name=field("اسم المنتج",optional(identity,"name"),250,false),brand=field("العلامة التجارية",optional(identity,"brand"),150,false),variant=field("الإصدار / النوع",optional(identity,"variant"),150,false),barcode=field("الباركود — فارغ إن لم يُقرأ",optional(identity,"barcode"),14,false);
  JSONArray inci=extraction.getJSONArray("ingredients");StringBuilder names=new StringBuilder();for(int i=0;i<inci.length();i++){if(i>0)names.append('\n');names.append(inci.getString(i));}EditText ingredients=field("المكونات — مكوّن INCI واحد في كل سطر",names.toString(),15000,true);
  CheckBox confirmed=check("طابقت هوية المنتج والباركود والمكونات يدويًا مع العبوة. أفهم أن الحفظ ينشئ مسودة ولا يمنح توثيقًا علميًا");
  int revision=proposal.getInt("productRevision");String id=proposal.getString("id");
  button("تأكيد البيانات المصححة وحفظ مسودة المنتج",()->{if(!confirmed.isChecked()){status.setText("التأكيد البشري المستقل مطلوب قبل حفظ البيانات");return;}try{
   String productName=name.getText().toString().trim(),bar=barcode.getText().toString().trim();if(productName.isEmpty()||(!bar.isEmpty()&&!bar.matches("[0-9]{8,14}"))){status.setText("تحقق من اسم المنتج والباركود");return;}
   JSONArray labels=new JSONArray();for(String entry:ingredients.getText().toString().split("\\r?\\n")){String value=entry.trim();if(value.isEmpty())continue;if(value.length()>150||labels.length()>=100){status.setText("الحد 100 مكوّن، وبحد أقصى 150 حرفًا لكل مكوّن");return;}labels.put(value);}
   JSONObject product=new JSONObject().put("name",productName).put("brand",brand.getText().toString().trim().isEmpty()?JSONObject.NULL:brand.getText().toString().trim()).put("variant",variant.getText().toString().trim().isEmpty()?JSONObject.NULL:variant.getText().toString().trim()).put("barcode",bar.isEmpty()?JSONObject.NULL:bar).put("ingredients",labels);
   JSONObject body=new JSONObject().put("expectedRevision",revision).put("confirmed",true).put("product",product);if(body.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8).length>19000){status.setText("حجم بيانات المكونات يتجاوز حد المراجعة؛ قلّص النص إلى قائمة INCI المقروءة فقط");return;}
   AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("حفظ مراجعة هوية العبوة").setMessage("سيُحدّث سجل المنتج ويزيد إصداره، ويعود إلى مسودة حتى تُراجع المعرفة والأدلة العلمية. لن تُسجل أي فعالية من قراءة الصورة وحدها.").setNegativeButton("إلغاء",null).setPositiveButton("تأكيد وحفظ المسودة",(d,which)->confirm(id,body)).create();SecureDialogs.show(dialog);
  }catch(JSONException error){status.setText("تعذر تجهيز تأكيد الهوية");}});
  button("العودة إلى الصور",this::showSelection);
 }
 private void offerAdvisorPhoto(String proposal,int revision){
  if(advisorScope==null)return;
  final AdvisorUiScope.Photo pending=AdvisorUiScope.photo(advisorScope,proposal,productId,revision);
  button("ربط نتيجة الصورة بالاستشارة بعد توثيق المنتج",()->{
   if(!pending.usableFor(host.advisorScope())){status.setText("تغيّرت الاستشارة؛ لم تُربط الصورة");return;}
   host.reusePhoto(pending);
  });
 }
 private void confirm(String proposal,JSONObject body){
  final String product=productId;final long version=contextVersion;
  final String scopedPath=path(product)+"/vision/"+proposal+"/confirm"+proposalScope();
  host.perform(client->client.request(scopedPath,body),response->{if(!current(product,version))return;content.removeAllViews();text("حُفظت مراجعة هوية المنتج كمسودة");text("إصدار المنتج: "+response.getInt("revision")+"\nالمراجعة العلمية لم تُنجز بهذا الإجراء.");button("فتح تفاصيل المنتج الحالية",()->host.productDetails(product));offerAdvisorPhoto(proposal,response.getInt("revision"));status.setText("تم حفظ البيانات البشرية المصححة؛ المنتج ما زال مسودة");},error->failure("confirm",error));
 }
 private void failure(String stage,Exception error){
  if((stage.equals("upload")||stage.equals("analyze"))&&productId!=null)showSelection();
  if(error instanceof AdvisorApi.ApiException){int code=((AdvisorApi.ApiException)error).status;
   if(code==503){status.setText(stage.equals("upload")?"تخزين الصور الخاص غير جاهز؛ لم يُثبت رفع المجموعة":stage.equals("analyze")?"الرؤية السحابية غير متاحة أو غير مفعلة، أو لم تُتحقق الميزانية. لا توجد قراءة بديلة، ولا تُعد الصور محللة":"خدمة الصور أو مخطط قاعدة البيانات غير جاهز؛ لم تُعتمد نتيجة");return;}
   if(code==409){status.setText("تغيّر إصدار المنتج أو مصدر الصورة. أعد فتح التفاصيل؛ لا تعاود طلب تحليل مدفوع تلقائيًا");return;}
   if(code==422||code==415||code==413){status.setText("رُفضت جودة الصورة أو صيغتها أو حجمها. استخدم صور عبوة واضحة لمنتج واحد ضمن الحدود المعروضة");return;}
   if(code==429){status.setText("الميزانية أو حد الاستخدام لا يسمحان بالتحليل الآن؛ لم يُنشأ طلب بديل");return;}
   if(code==403){status.setText("لا تسمح صلاحيتك برفع الصور أو مراجعة الهوية");return;}
  }
  if(stage.equals("prepare")){status.setText("تعذر تجهيز الصورة محليًا. اختر JPEG أو PNG أو WebP، بأبعاد 64–4096 بكسل وبحد 16MP وحجم مصدر لا يزيد عن 5MB؛ قد تحتاج لقطة أصغر أو أوضح");return;}
  status.setText(stage.equals("analyze")?"تعذر إثبات اكتمال التحليل. احتُفظ بمعرّف الطلب؛ افحص حالته دون إنشاء استدعاء جديد":"تعذر إكمال العملية. البيانات المعروضة لم تُعتمد آليًا؛ تحقق من الاتصال وأعد المحاولة يدويًا");
 }
}
