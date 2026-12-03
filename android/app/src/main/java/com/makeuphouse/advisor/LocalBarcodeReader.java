package com.makeuphouse.advisor;

import android.graphics.Bitmap;
import android.os.Looper;
import android.graphics.BitmapFactory;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

/** Bundled on-device scanner. No application network requests, URI fetching, upload or product approval. */
final class LocalBarcodeReader {
 interface Callback {void completed(BarcodeIdentityPolicy.Result result);}
 static final class Scan implements AutoCloseable {
  private final AtomicBoolean cancelled=new AtomicBoolean();
  @Override public void close(){cancelled.set(true);}
 }
 private static final AtomicBoolean ACTIVE=new AtomicBoolean();
 static Scan read(byte[] preparedJpeg,Executor worker,Executor callbacks,Callback callback){
  if(worker==null||callbacks==null||callback==null)throw new IllegalArgumentException("Executors and callback required");
  Scan scan=new Scan();
  if(preparedJpeg==null||preparedJpeg.length==0||preparedJpeg.length>2*1024*1024||!"image/jpeg".equals(ImageUploadPolicy.mime(preparedJpeg))){deliver(scan,callbacks,callback,new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.INVALID,null));return scan;}
  if(!ACTIVE.compareAndSet(false,true)){deliver(scan,callbacks,callback,new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.BUSY,null));return scan;}
  final byte[] bytes;try{bytes=preparedJpeg.clone();}catch(OutOfMemoryError memory){ACTIVE.set(false);deliver(scan,callbacks,callback,new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.UNAVAILABLE,null));return scan;}
  try{worker.execute(()->decode(scan,bytes,callbacks,callback));}catch(RuntimeException rejected){Arrays.fill(bytes,(byte)0);ACTIVE.set(false);deliver(scan,callbacks,callback,new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.UNAVAILABLE,null));}
  return scan;
 }
 private static void decode(Scan scan,byte[] bytes,Executor callbacks,Callback callback){
  Bitmap bitmap=null;BarcodeScanner scanner=null;
  try{
   if(Looper.myLooper()==Looper.getMainLooper())throw new IllegalStateException("Barcode decoding requires a worker executor");
   if(scan.cancelled.get()){Arrays.fill(bytes,(byte)0);ACTIVE.set(false);return;}
   BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
   if(!BarcodeIdentityPolicy.validImage(bounds.outWidth,bounds.outHeight,bytes.length))throw new IllegalArgumentException("Invalid barcode image geometry");
   BitmapFactory.Options options=new BitmapFactory.Options();options.inPreferredConfig=Bitmap.Config.ARGB_8888;bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
   if(bitmap==null||!BarcodeIdentityPolicy.validImage(bitmap.getWidth(),bitmap.getHeight(),bytes.length))throw new IllegalArgumentException("Invalid barcode image");
   Arrays.fill(bytes,(byte)0);
   scanner=BarcodeScanning.getClient(new BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_EAN_13,Barcode.FORMAT_EAN_8,Barcode.FORMAT_UPC_A).build());
   final Bitmap ownedBitmap=bitmap;final BarcodeScanner ownedScanner=scanner;
   scanner.process(InputImage.fromBitmap(bitmap,0)).addOnCompleteListener(Runnable::run,task->{
    BarcodeIdentityPolicy.Result result=new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.UNAVAILABLE,null);
    try{if(task.isSuccessful()){
     List<Barcode> found=task.getResult();ArrayList<BarcodeIdentityPolicy.Candidate> candidates=new ArrayList<>();
     if(found!=null&&found.size()<=16){for(Barcode code:found){BarcodeIdentityPolicy.Format format=code.getFormat()==Barcode.FORMAT_EAN_13?BarcodeIdentityPolicy.Format.EAN13:code.getFormat()==Barcode.FORMAT_EAN_8?BarcodeIdentityPolicy.Format.EAN8:code.getFormat()==Barcode.FORMAT_UPC_A?BarcodeIdentityPolicy.Format.UPCA:null;candidates.add(new BarcodeIdentityPolicy.Candidate(format,code.getRawValue()));}result=BarcodeIdentityPolicy.choose(candidates);}else result=new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.AMBIGUOUS,null);
    }}catch(RuntimeException invalid){result=new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.INVALID,null);}
    finally{try{ownedScanner.close();}catch(RuntimeException ignored){}finally{ownedBitmap.recycle();ACTIVE.set(false);}}
    deliver(scan,callbacks,callback,result);
   });
  }catch(RuntimeException|OutOfMemoryError error){Arrays.fill(bytes,(byte)0);try{if(scanner!=null)scanner.close();}catch(RuntimeException ignored){}if(bitmap!=null&&!bitmap.isRecycled())bitmap.recycle();ACTIVE.set(false);deliver(scan,callbacks,callback,new BarcodeIdentityPolicy.Result(BarcodeIdentityPolicy.Status.UNAVAILABLE,null));}
 }
 private static void deliver(Scan scan,Executor executor,Callback callback,BarcodeIdentityPolicy.Result result){
  try{executor.execute(()->{if(!scan.cancelled.get())callback.completed(result);});}catch(RuntimeException ignored){/* Closed lifecycle/executor: discard without exposing or persisting image data. */}
 }
 private LocalBarcodeReader(){}
}
