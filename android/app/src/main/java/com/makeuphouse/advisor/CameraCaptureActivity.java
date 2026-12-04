package com.makeuphouse.advisor;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Size;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.Preview;
import androidx.camera.core.TorchState;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.FileProvider;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.LifecycleRegistry;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.File;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.Executor;

/** Captures a private rear-camera JPEG; upload and cloud consent remain in VisionScreen. */
public final class CameraCaptureActivity extends Activity implements LifecycleOwner {
 public static final int REQUEST_PRODUCT_PHOTO=4102;
 private static final int REQUEST_PERMISSION=4103;
 private final LifecycleRegistry lifecycle=new LifecycleRegistry(this);
 private final Executor main=command->new Handler(Looper.getMainLooper()).post(command);
 private PreviewView preview;
 private TextView status;
 private Button capture,torch;
 private ProcessCameraProvider provider;
 private ImageCapture imageCapture;
 private Camera camera;
 private File pending;
 private boolean busy,delivered,closed,torchOn,starting;
 @NonNull @Override public Lifecycle getLifecycle(){return lifecycle;}
 @Override protected void onCreate(Bundle saved){
  super.onCreate(saved);lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_CREATE);
  if(BuildConfig.DEBUG)getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  setResult(RESULT_CANCELED);setContentView(R.layout.activity_camera_capture);
  preview=findViewById(R.id.camera_preview);status=findViewById(R.id.camera_status);
  capture=findViewById(R.id.camera_capture);torch=findViewById(R.id.camera_torch);
  preview.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
  preview.setScaleType(PreviewView.ScaleType.FIT_CENTER);
  capture.setOnClickListener(v->capture());torch.setOnClickListener(v->toggleTorch());
  findViewById(R.id.camera_cancel).setOnClickListener(v->cancel());
  if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)startCamera();
  else requestPermissions(new String[]{Manifest.permission.CAMERA},REQUEST_PERMISSION);
 }
 @Override protected void onStart(){super.onStart();lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_START);}
 @Override protected void onResume(){super.onResume();lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_RESUME);}
 @Override protected void onPause(){lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_PAUSE);super.onPause();}
 @Override protected void onStop(){
  if(camera!=null&&torchOn){camera.getCameraControl().enableTorch(false);torchOn=false;torch.setText(R.string.camera_torch_off);}
  lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_STOP);super.onStop();
 }
 @Override protected void onDestroy(){
  closed=true;if(provider!=null)provider.unbindAll();
  lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_DESTROY);
  if(!delivered)discard();super.onDestroy();
 }
 @Override public void onBackPressed(){cancel();}
 @Override public void onRequestPermissionsResult(int requestCode,@NonNull String[] permissions,@NonNull int[] grants){
  super.onRequestPermissionsResult(requestCode,permissions,grants);
  if(requestCode!=REQUEST_PERMISSION||closed)return;
  if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED)startCamera();
  else status.setText(R.string.camera_permission_required);
 }
 private boolean active(){return !closed&&!isFinishing()&&!isDestroyed();}
 private void startCamera(){
  if(starting||provider!=null||!active())return;starting=true;
  ListenableFuture<ProcessCameraProvider> future=ProcessCameraProvider.getInstance(this);
  future.addListener(()->{
   if(!active())return;
   try{
    provider=future.get();
    if(!provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA))throw new IllegalStateException("Rear camera unavailable");
    int rotation=preview.getDisplay()==null?android.view.Surface.ROTATION_0:preview.getDisplay().getRotation();
    Preview live=new Preview.Builder().setTargetRotation(rotation).build();live.setSurfaceProvider(preview.getSurfaceProvider());
    ResolutionSelector resolution=new ResolutionSelector.Builder().setResolutionStrategy(new ResolutionStrategy(new Size(2048,1536),ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)).build();
    imageCapture=new ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).setJpegQuality(90).setOutputFormat(ImageCapture.OUTPUT_FORMAT_JPEG).setResolutionSelector(resolution).setTargetRotation(rotation).build();
    imageCapture.setFlashMode(ImageCapture.FLASH_MODE_OFF);
    provider.unbindAll();camera=provider.bindToLifecycle(this,CameraSelector.DEFAULT_BACK_CAMERA,live,imageCapture);
    camera.getCameraInfo().getTorchState().observe(this,value->{torchOn=value!=null&&value==TorchState.ON;torch.setText(torchOn?R.string.camera_torch_on:R.string.camera_torch_off);});
    capture.setEnabled(true);torch.setEnabled(camera.getCameraInfo().hasFlashUnit());
    if(!camera.getCameraInfo().hasFlashUnit())torch.setContentDescription(getString(R.string.camera_no_flash));
    status.setText(R.string.camera_ready);
   }catch(Exception error){imageCapture=null;capture.setEnabled(false);torch.setEnabled(false);status.setText(R.string.camera_unavailable);}
   finally{starting=false;}
  },main);
 }
 private void toggleTorch(){
  if(!active()||busy||camera==null||!camera.getCameraInfo().hasFlashUnit())return;
  final boolean next=!torchOn;torch.setEnabled(false);
  ListenableFuture<Void> changed=camera.getCameraControl().enableTorch(next);
  changed.addListener(()->{if(!active())return;try{changed.get();torchOn=next;torch.setText(torchOn?R.string.camera_torch_on:R.string.camera_torch_off);}catch(Exception error){status.setText(R.string.camera_torch_failed);}finally{torch.setEnabled(!busy);}},main);
 }
 private File newPhoto()throws IOException{
  File directory=new File(getCacheDir(),"product-camera");
  if(!directory.isDirectory()&&!directory.mkdirs())throw new IOException("Private capture directory unavailable");
  // Clean only this feature's expired temporary files, never gallery/document files.
  File[] previous=directory.listFiles();if(previous!=null)for(File file:previous)if(file.isFile()&&file.getName().endsWith(".jpg")&&System.currentTimeMillis()-file.lastModified()>60*60*1000L)file.delete();
  return new File(directory,UUID.randomUUID()+".jpg");
 }
 private void capture(){
  if(!active()||busy||imageCapture==null)return;
  busy=true;capture.setEnabled(false);torch.setEnabled(false);status.setText(R.string.camera_capturing);
  final File photo;
  try{photo=newPhoto();pending=photo;}catch(IOException error){failed(R.string.camera_capture_failed);return;}
  if(preview.getDisplay()!=null)imageCapture.setTargetRotation(preview.getDisplay().getRotation());
  try{imageCapture.takePicture(new ImageCapture.OutputFileOptions.Builder(photo).build(),main,new ImageCapture.OnImageSavedCallback(){
   @Override public void onImageSaved(@NonNull ImageCapture.OutputFileResults result){
    if(!active()){photo.delete();return;}
    if(!photo.isFile()||photo.length()<1||photo.length()>ImageUploadPolicy.MAX_SOURCE_BYTES){photo.delete();pending=null;failed(R.string.camera_photo_too_large);return;}
    try{
     Uri uri=FileProvider.getUriForFile(CameraCaptureActivity.this,getPackageName()+".camera-files",photo);
     Intent data=new Intent().setDataAndType(uri,"image/jpeg");data.setClipData(ClipData.newRawUri("product-photo",uri));data.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
     delivered=true;pending=null;setResult(RESULT_OK,data);finish();
    }catch(IllegalArgumentException error){photo.delete();pending=null;failed(R.string.camera_capture_failed);}
   }
   @Override public void onError(@NonNull ImageCaptureException error){photo.delete();if(pending==photo)pending=null;if(active())failed(R.string.camera_capture_failed);}
  });}catch(RuntimeException error){photo.delete();pending=null;failed(R.string.camera_capture_failed);}
 }
 private void failed(int message){busy=false;if(active()){status.setText(message);capture.setEnabled(imageCapture!=null);torch.setEnabled(camera!=null&&camera.getCameraInfo().hasFlashUnit());}}
 private void discard(){if(pending!=null){pending.delete();pending=null;}}
 private void cancel(){closed=true;discard();setResult(RESULT_CANCELED);finish();}
}
