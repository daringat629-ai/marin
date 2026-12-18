package kg.bat.pushupai;
import android.Manifest;import android.app.Activity;import android.content.pm.PackageManager;import android.os.Bundle;
import android.view.WindowManager;import android.webkit.*;
public class MainActivity extends Activity{
 WebView w;PermissionRequest pending;
 @Override protected void onCreate(Bundle b){super.onCreate(b);
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  w=new WebView(this);setContentView(w);
  WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
  s.setMediaPlaybackRequiresUserGesture(false);s.setAllowFileAccess(true);
  w.setWebChromeClient(new WebChromeClient(){
   @Override public void onPermissionRequest(PermissionRequest r){
    if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)r.grant(r.getResources());
    else{pending=r;requestPermissions(new String[]{Manifest.permission.CAMERA},1);}}});
  if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.CAMERA},1);
  w.loadUrl("file:///android_asset/index.html");}
 @Override public void onRequestPermissionsResult(int c,String[] p,int[] g){
  if(pending!=null){if(g.length>0&&g[0]==PackageManager.PERMISSION_GRANTED)pending.grant(pending.getResources());else pending.deny();pending=null;}}
 @Override public void onBackPressed(){if(w.canGoBack())w.goBack();else super.onBackPressed();}
}
