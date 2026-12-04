package com.makeuphouse.advisor;
import android.app.AlertDialog;
import android.view.WindowManager;

final class SecureDialogs {
 static AlertDialog show(AlertDialog dialog){
  if(dialog.getWindow()!=null){if(BuildConfig.DEBUG)dialog.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);else dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);}
  dialog.show();return dialog;
 }
}
