package xyz.etworks.thistledown;

import android.Manifest;
import android.app.NotificationManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/** The page. It belongs to the app, not to the window, so it goes on with the window shut. Everything here runs on the main thread unless it says so. */
final class Home {
    static WebView web;
    static MainActivity act; // the window, while there is one
    static int colour = 0xff0f080c;
    static boolean light, calling;
    private static MutableContextWrapper around;
    private static String origin = "";
    private static long gone;
    private static boolean listening;
    private static Context app;
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final Map<Integer, OutputStream> saving = new HashMap<>();

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("app", Context.MODE_PRIVATE); }
    static boolean stay(Context c) { return prefs(c).getBoolean("stay", true); }

    /** Makes the page if there isn't one. */
    static void open(Context c) {
        app = c.getApplicationContext();
        if (web != null) return;
        around = new MutableContextWrapper(act != null ? act : app);
        WebView w = web = new WebView(around);
        if ((app.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        w.setBackgroundColor(Color.TRANSPARENT);
        w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportMultipleWindows(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom((int) (app.getResources().getConfiguration().fontScale * 100));
        w.addJavascriptInterface(new Bridge(), "TDShell");
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return leave(r.getUrl().toString()); }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { // the phone wanted its memory back, or the viewer crashed or was updated
                android.util.Log.w("Thistledown", "The web viewer stopped. Crashed: " + d.didCrash());
                long now = android.os.SystemClock.elapsedRealtime(), before = gone;
                gone = now;
                if (before != 0 && now - before < 5000) return false; // it keeps happening, so let the app close
                close();
                if (act != null) act.recreate(); else if (stay(app)) open(app);
                return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean tapped, Message m) { // a link that wants a new window
                WebView t = new WebView(app);
                t.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) { leave(r.getUrl().toString()); x.destroy(); return true; }
                });
                ((WebView.WebViewTransport) m.obj).setWebView(t);
                m.sendToTarget();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> f, FileChooserParams p) { return act != null && act.choose(f, p); }
            @Override public void onPermissionRequest(PermissionRequest r) {
                if (origin.isEmpty() || !r.getOrigin().toString().startsWith(origin)) { r.deny(); return; }
                if (act != null) act.allow(r); else MainActivity.answer(app, r);
            }
        });
        new Thread(() -> {
            try {
                String u = Core.open(app);
                main.post(() -> { if (web != w) return; origin = u.substring(0, u.indexOf('?')); w.loadUrl(u); });
            } catch (Exception e) { main.post(() -> { if (act != null) act.broken(e.getMessage()); }); }
        }).start();
        if (!listening) { // tell the page when the phone moves to another network
            listening = true;
            app.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
                private boolean first = true;
                @Override public void onAvailable(Network n) { if (first) first = false; else js("dispatchEvent(new Event('online'))"); }
            });
        }
    }

    static void close() {
        WebView w = web;
        web = null;
        if (w == null) return;
        if (w.getParent() != null) ((android.view.ViewGroup) w.getParent()).removeView(w);
        w.destroy();
    }

    /** The window came or went. */
    static void window(MainActivity a) { act = a; if (around != null) around.setBaseContext(a != null ? a : app); }

    /** From any thread. */
    static void js(String code) { main.post(() -> { if (web != null) web.evaluateJavascript(code, null); }); }

    /** After a sleep the page's address may be shut. From any thread. */
    static void wake() {
        if (origin.isEmpty()) return;
        new Thread(() -> {
            try { Core.open(app); } catch (Exception e) { android.util.Log.w("Thistledown", "Waking up: " + e.getMessage()); main.post(() -> { close(); if (act != null) act.recreate(); }); }
        }).start();
    }

    /** Links go to the phone's browser; only our own page stays here. */
    static boolean leave(String u) {
        if (!origin.isEmpty() && u.startsWith(origin) || u.startsWith("about:") || u.startsWith("blob:")) return false;
        if (u.startsWith("thistledown:")) { new Thread(() -> Core.link(u)).start(); return true; }
        if (u.startsWith("https:") || u.startsWith("http:") || u.startsWith("mailto:") || u.startsWith("tel:"))
            try { app.startActivity(new Intent(u.startsWith("tel:") ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { say("Nothing on this phone opens that link."); }
        return true;
    }

    static void say(String s) { main.post(() -> Toast.makeText(app, s, Toast.LENGTH_LONG).show()); }

    /** Puts a file in Downloads, piece by piece. */
    private static void keep(int id, String name, byte[] data, boolean end) throws Exception {
        OutputStream out = saving.get(id);
        name = name.replaceAll("[/\\\\:*?\"<>|\\p{Cntrl}]", "_");
        if (out == null) {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                out = app.getContentResolver().openOutputStream(app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v));
            } else {
                File d = app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), f = new File(d, name);
                for (int i = 2; f.exists(); i++) f = new File(d, i + " " + name);
                out = new FileOutputStream(f);
            }
            saving.put(id, out);
        }
        out.write(data);
        if (end) { out.close(); saving.remove(id); say("Saved " + name + " in Downloads."); }
    }

    /** What the page may ask for. Called on a thread of the web viewer's. */
    private static final class Bridge {
        @JavascriptInterface public String state() {
            try {
                return new JSONObject().put("notify", app.getSystemService(NotificationManager.class).areNotificationsEnabled()).put("stay", stay(app))
                    .put("battery", app.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(app.getPackageName())).toString();
            } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface public void post(String text) {
            try {
                JSONObject m = new JSONObject(text);
                switch (m.getString("op")) {
                    case "notify": Notes.show(app, m.getInt("id"), m.optString("title"), m.optString("text"), m.optString("kind")); break;
                    case "save": synchronized (saving) { keep(m.getInt("id"), m.optString("name", "file"), Base64.decode(m.getString("data"), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP), m.getBoolean("end")); } break;
                    case "open": String u = m.getString("url"); main.post(() -> leave(u)); break;
                    case "ready": main.post(() -> { if (!prefs(app).getBoolean("asked", false)) { prefs(app).edit().putBoolean("asked", true).apply(); ask(); } }); break;
                    case "ask-notify": main.post(Home::ask); break;
                    case "stay": boolean on = m.getBoolean("on"); main.post(() -> { prefs(app).edit().putBoolean("stay", on).apply(); Stay.look(app); }); break;
                    case "call": boolean now = m.getBoolean("on"); main.post(() -> { calling = now; Stay.look(app); if (act != null) act.awake(now); }); break;
                    case "battery": main.post(() -> { if (act != null) act.startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + app.getPackageName()))); }); break;
                    case "paint": int c = Color.parseColor(m.getString("c")); boolean l = m.getBoolean("light"); main.post(() -> { colour = c; light = l; if (act != null) act.paint(); }); break;
                    default: break;
                }
            } catch (Exception e) { android.util.Log.w("Thistledown", "From the page: " + e); if (text.contains("\"save\"")) say("That file couldn't be saved."); }
        }
    }

    private static void ask() {
        if (act == null) return;
        if (Build.VERSION.SDK_INT >= 33 && app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) act.requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2);
        else if (!app.getSystemService(NotificationManager.class).areNotificationsEnabled()) act.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app.getPackageName()));
    }
}
