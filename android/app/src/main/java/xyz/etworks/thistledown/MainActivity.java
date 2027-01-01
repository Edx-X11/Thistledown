package xyz.etworks.thistledown;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.util.ArrayList;
import java.util.List;

/** The window. The page in it is Home's, and stays when this goes. */
public final class MainActivity extends Activity {
    private FrameLayout box;
    private ValueCallback<Uri[]> files;
    private PermissionRequest asked;
    private WifiManager.MulticastLock lan;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        box = new FrameLayout(this);
        setContentView(box);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            box.setOnApplyWindowInsetsListener((v, i) -> { // keep clear of the bars, the camera and the keyboard
                android.graphics.Insets s = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(s.left, s.top, s.right, s.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        paint();
        if (old()) {
            new AlertDialog.Builder(this).setTitle("Your phone's web viewer is too old").setMessage("Thistledown shows its pages with Android System WebView, and this phone's one needs an update. Update it in the Play Store, then open Thistledown again.")
                .setPositiveButton("Update", (d, w) -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))); } catch (ActivityNotFoundException ignored) { } finish(); })
                .setNegativeButton("Close", (d, w) -> finish()).setCancelable(false).show();
            return;
        }
        Home.window(this);
        Home.open(this);
        if (Home.web.getParent() != null) ((ViewGroup) Home.web.getParent()).removeView(Home.web);
        box.addView(Home.web);
        if (b == null) link(getIntent());
    }

    /** The page needs a WebView from 2023 or later. Phones get newer ones from the Play Store, whatever their Android. */
    private static boolean old() {
        android.content.pm.PackageInfo p = WebView.getCurrentWebViewPackage();
        try { return p == null || Integer.parseInt(p.versionName.split("\\.")[0]) < 111; } catch (NumberFormatException e) { return false; }
    }

    void broken(String why) { if (!isFinishing()) new AlertDialog.Builder(this).setTitle("Thistledown couldn't start").setMessage(why).setPositiveButton("Close", (d, w) -> finish()).show(); }

    void paint() {
        box.setBackgroundColor(Home.colour);
        View d = getWindow().getDecorView();
        int f = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        d.setSystemUiVisibility(Home.light ? d.getSystemUiVisibility() | f : d.getSystemUiVisibility() & ~f);
    }

    /** The screen stays on in a call. */
    void awake(boolean on) { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }

    private void link(Intent i) {
        if (i == null) return;
        int go = i.getIntExtra("go", 0);
        if (go != 0) { Home.js("typeof Phone==='object'&&Phone.tapped(" + go + ")"); i.removeExtra("go"); }
        if ("thistledown".equals(i.getScheme())) { String u = i.getDataString(); new Thread(() -> { try { Core.open(getApplicationContext()); Core.link(u); } catch (Exception ignored) { } }).start(); }
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); link(i); }

    boolean choose(ValueCallback<Uri[]> f, WebChromeClient.FileChooserParams p) {
        if (files != null) files.onReceiveValue(null);
        files = f;
        String[] t = p.getAcceptTypes();
        boolean known = t != null && t.length == 1 && t[0].matches("(image|video|audio)/.*");
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(known ? t[0] : "*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
        try { startActivityForResult(i, 1); } catch (ActivityNotFoundException e) { files = null; return false; }
        return true;
    }

    @Override protected void onActivityResult(int code, int result, Intent d) {
        if (code != 1 || files == null) return;
        Uri[] out = null;
        if (result == RESULT_OK && d != null) {
            if (d.getClipData() != null) { out = new Uri[d.getClipData().getItemCount()]; for (int i = 0; i < out.length; i++) out[i] = d.getClipData().getItemAt(i).getUri(); }
            else if (d.getData() != null) out = new Uri[] { d.getData() };
        }
        files.onReceiveValue(out);
        files = null;
    }

    private static String needs(String what) { return PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(what) ? Manifest.permission.RECORD_AUDIO : PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(what) ? Manifest.permission.CAMERA : null; }

    /** The page wants the microphone or camera: ask the person if Android hasn't yet. */
    void allow(PermissionRequest r) {
        List<String> ask = new ArrayList<>();
        for (String w : r.getResources()) { String n = needs(w); if (n != null && checkSelfPermission(n) != PackageManager.PERMISSION_GRANTED) ask.add(n); }
        if (ask.isEmpty()) { answer(this, r); return; }
        if (asked != null) asked.deny();
        asked = r;
        requestPermissions(ask.toArray(new String[0]), 3);
    }

    /** Gives the page what Android has allowed, and nothing else. */
    static void answer(Context c, PermissionRequest r) {
        List<String> ok = new ArrayList<>();
        for (String w : r.getResources()) { String n = needs(w); if (n != null && c.checkSelfPermission(n) == PackageManager.PERMISSION_GRANTED) ok.add(w); }
        if (ok.isEmpty()) r.deny(); else r.grant(ok.toArray(new String[0]));
    }

    @Override public void onRequestPermissionsResult(int code, String[] what, int[] got) {
        if (code == 3 && asked != null) { answer(this, asked); asked = null; }
        if (code == 2) Stay.look(this);
    }

    private void back() {
        if (Home.web == null) { finish(); return; }
        Home.web.evaluateJavascript("typeof Phone==='object'&&Phone.back()", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }
    @SuppressWarnings("deprecation") @Override public void onBackPressed() { back(); }

    @Override protected void onStart() {
        super.onStart();
        if (Home.web == null) return;
        Home.js("if(typeof Phone==='object')Phone.front=true");
        Home.wake();
        Stay.look(this);
        if (lan == null) { lan = getApplicationContext().getSystemService(WifiManager.class).createMulticastLock("thistledown"); lan.setReferenceCounted(false); }
        lan.acquire();
    }

    @Override protected void onStop() {
        super.onStop();
        Home.js("if(typeof Phone==='object')Phone.front=false");
        if (lan != null) lan.release();
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        box.removeAllViews();
        if (Home.act != this) return;
        Home.window(null);
        if (isFinishing() && !Home.stay(this) && !Home.calling) Home.close();
    }
}
