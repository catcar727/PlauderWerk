package de.hitzler.plauderwerk;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;

import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    static volatile boolean visible;
    private static final int REQ_LOGIN = 1, REQ_PICK = 2, REQ_CAMERA = 3, REQ_NOTIF = 4, REQ_BG = 5, REQ_MIC = 6, REQ_VIDEO = 7, REQ_LOC = 8, REQ_RAW = 9;

    private final Handler h = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newFixedThreadPool(3), uploads = Executors.newSingleThreadExecutor();
    private final List<String> queue = new ArrayList<>();
    private WebView web;
    private boolean ready;
    private Api api;
    private Outbox outbox;
    private Backdrop backdrop;
    private Recorder recorder;
    private Locator locator;
    private final Video video = new Video();
    private String film;
    private Uri photo;
    private String bgPage = "chat";
    private AppUpdateManager updates;
    private AppUpdateInfo updateInfo;
    private ConnectivityManager.NetworkCallback net;

    private final InstallStateUpdatedListener updateListener = s -> {
        if (s.installStatus() == InstallStatus.DOWNLOADED) update("ready", 0);
        else if (s.installStatus() == InstallStatus.DOWNLOADING || s.installStatus() == InstallStatus.PENDING)
            update("loading", s.totalBytesToDownload() > 0 ? (int) (s.bytesDownloaded() * 100 / s.totalBytesToDownload()) : 0);
        else if (s.installStatus() == InstallStatus.FAILED) update("error", 0);
        else if (s.installStatus() == InstallStatus.CANCELED) update("available", 0);
    };

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        api = new Api(this);
        outbox = new Outbox(this);
        backdrop = new Backdrop(this);
        recorder = new Recorder(this, outbox, c -> { awake(recorder.running()); js(c); });
        locator = new Locator(this, this::js);
        if (b != null) film = b.getString("film");
        else dropFilms(null);
        if (b != null) bgPage = b.getString("bgPage", "chat");
        if (b != null && b.getString("photo") != null) photo = Uri.parse(b.getString("photo"));
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            // In dieser Ansicht läuft ausschließlich die mitgelieferte Oberfläche.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
        });
        web.addJavascriptInterface(new Bridge(), "N");
        web.setOnApplyWindowInsetsListener((v, i) -> { insets(i); return i; });
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        updates = AppUpdateManagerFactory.create(this);
        updates.registerListener(updateListener);
        net = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { js("window.onNet&&onNet()"); }
        };
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(net);
        if (b == null) incoming(getIntent());
    }

    /* ---------- Oberfläche ---------- */
    private void js(String code) {
        h.post(() -> {
            if (web == null) return;
            if (ready) web.evaluateJavascript(code, null); else queue.add(code);
        });
    }

    private void insets(WindowInsets i) {
        if (i == null || web == null) return;
        float d = getResources().getDisplayMetrics().density;
        int top, bottom;
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = x.top;
            bottom = Math.max(x.bottom, i.getInsets(WindowInsets.Type.ime()).bottom);
        } else {
            top = i.getSystemWindowInsetTop();
            bottom = i.getSystemWindowInsetBottom();
        }
        js("document.documentElement.style.setProperty('--sat','" + Math.round(top / d) + "px');document.documentElement.style.setProperty('--sab','" + Math.round(bottom / d) + "px')");
    }

    private void back() { web.evaluateJavascript("window.onBack?onBack():false", v -> { if (!"true".equals(v)) moveTaskToBack(true); }); }

    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() { back(); }

    @Override
    protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (photo != null) b.putString("photo", photo.toString()); b.putString("bgPage", bgPage); b.putString("film", film); }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        web.onResume();
        js("window.onActive&&onActive(true)");
        checkUpdate(false);
    }

    @Override
    protected void onPause() {
        visible = false;
        if (ready) web.evaluateJavascript("window.onActive&&onActive(false)", null);
        // Im Hintergrund schaltet Android das Mikrofon ab. Die Aufnahme bleibt erhalten.
        recorder.finish();
        locator.finish();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        updates.unregisterListener(updateListener);
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(net);
        recorder.cancel();
        locator.stop();
        video.cancel();
        io.shutdown();
        uploads.shutdown();
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    /* ---------- Meldung angetippt oder aus anderer App geteilt ---------- */
    @Override
    protected void onNewIntent(Intent i) { super.onNewIntent(i); incoming(i); }

    @SuppressWarnings("deprecation")
    private void incoming(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        int conv = i.getIntExtra("conv", 0);
        if (conv > 0) { js("onOpen({conv:" + conv + "})"); return; }
        String a = i.getAction();
        if (!Intent.ACTION_SEND.equals(a) && !Intent.ACTION_SEND_MULTIPLE.equals(a)) return;
        List<Uri> l = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND.equals(a)) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) l.add(u); }
            else { ArrayList<Uri> m = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (m != null) l.addAll(m); }
        } catch (RuntimeException ignored) { }
        CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        take(l, r -> { if (t != null) r.put("text", t.toString()); return "onOpen({share:" + r + "})"; });
    }

    private interface Call { String with(JSONObject r) throws Exception; }

    /** Kopiert gewählte Dateien in den Ausgang und gibt sie an die Oberfläche. */
    private void take(List<Uri> l, Call c) { take(l, false, c); }

    private void take(List<Uri> l, boolean raw, Call c) {
        io.execute(() -> {
            JSONArray files = new JSONArray();
            String error = null;
            for (Uri u : l.subList(0, Math.min(10, l.size()))) {
                // Eigene Dateien der App nie über einen fremden Aufruf herausgeben
                if (u == null || (getPackageName() + ".dateien").equals(u.getAuthority()) && !u.equals(photo)) continue;
                try { files.put(outbox.add(u, raw)); } catch (Exception e) { error = e.getMessage(); }
            }
            if (l.size() > 10) error = "Es gehen höchstens zehn Dateien auf einmal.";
            try { js(c.with(new JSONObject().put("files", files).put("error", error))); } catch (Exception ignored) { }
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent d) {
        super.onActivityResult(req, res, d);
        if (req == REQ_LOGIN) {
            String code = d == null ? null : d.getStringExtra("code"), base = d == null ? null : d.getStringExtra("base"), err = d == null ? null : d.getStringExtra("error");
            if (res != RESULT_OK || code == null) { login(false, err); return; }
            io.execute(() -> {
                try { api.finishLogin(base, code); login(true, null); }
                catch (Exception e) { login(false, e.getMessage()); }
            });
        } else if ((req == REQ_PICK || req == REQ_RAW) && res == RESULT_OK && d != null) {
            List<Uri> l = new ArrayList<>();
            ClipData c = d.getClipData();
            if (c != null) for (int i = 0; i < c.getItemCount(); i++) l.add(c.getItemAt(i).getUri());
            else if (d.getData() != null) l.add(d.getData());
            take(l, req == REQ_RAW, r -> (req == REQ_RAW ? "onRaw(" : "onPicked(") + r + ")");
        } else if (req == REQ_BG && res == RESULT_OK && d != null && d.getData() != null) {
            Uri u = d.getData();
            String p = JSONObject.quote(bgPage);
            io.execute(() -> {
                try { js("onBg({page:" + p + ",id:" + JSONObject.quote(backdrop.add(u)) + "})"); }
                catch (Exception e) { js("onBg({error:" + JSONObject.quote(e.getMessage()) + "})"); }
            });
        } else if (req == REQ_CAMERA && res == RESULT_OK && photo != null) {
            take(List.of(photo), r -> { new File(getCacheDir(), "kamera/foto.jpg").delete(); return "onPicked(" + r + ")"; });
        } else if (req == REQ_VIDEO && film != null) {
            if (res == RESULT_OK) filmed(d); else dropFilms(null);
        }
    }

    /* ---------- Aufnehmen ---------- */
    private void awake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private File films() { return new File(getCacheDir(), "kamera"); }

    /** Räumt alte Aufnahmen weg, außer der genannten. */
    private void dropFilms(String keep) {
        File[] l = films().listFiles((d, n) -> n.startsWith("video") && !n.equals(keep));
        if (l != null) for (File f : l) f.delete();
    }

    private void filmed(Intent d) {
        File in = new File(films(), film);
        if (in.length() == 0) {
            // Manche Kamera-Apps speichern an einem eigenen Ort
            if (d != null && d.getData() != null) take(List.of(d.getData()), r -> "onPicked(" + r + ")");
            return;
        }
        js("onVideo({pct:0})");
        awake(true);
        video.shrink(this, in, new File(films(), "video-klein-" + film), p -> js("onVideo({pct:" + p + "})"), f -> {
            awake(false);
            io.execute(() -> {
                try {
                    try { Video.dropLocation(f); } catch (java.io.IOException e) { throw new java.io.IOException("Das Video lässt sich nicht lesen."); }
                    JSONObject o = outbox.adopt(f, "Video.mp4", "video/mp4", Video.thumb(f));
                    js("onVideo({file:" + o + "})");
                } catch (Exception e) {
                    f.delete();
                    js("onVideo({error:" + JSONObject.quote(e.getMessage()) + "})");
                }
            });
        });
    }

    private void login(boolean ok, String error) { js("onLogin({ok:" + ok + ",error:" + JSONObject.quote(error == null ? "" : error) + "})"); }

    @Override
    public void onRequestPermissionsResult(int req, String[] p, int[] r) {
        super.onRequestPermissionsResult(req, p, r);
        if (req == REQ_LOC) {
            if (Locator.allowed(this)) locator.start();
            else js("onLoc({state:'" + (r.length == 0 || shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_COARSE_LOCATION) ? "denied" : "blocked") + "'})");
        }
        if (req == REQ_MIC) {
            if (r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED) recorder.start();
            else js("onRec({state:'" + (r.length == 0 || shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) ? "denied" : "blocked") + "'})");
        }
        js("window.onActive&&onActive(true)");
    }

    /* ---------- Updates, ausschließlich über Google Play ---------- */
    private void update(String state, int pct) { js("window.onUpdate&&onUpdate({state:'" + state + "',pct:" + pct + "})"); }

    private void checkUpdate(boolean asked) {
        updates.getAppUpdateInfo().addOnSuccessListener(i -> {
            updateInfo = i;
            if (i.installStatus() == InstallStatus.DOWNLOADED) update("ready", 0);
            else if (i.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE && i.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                if (i.installStatus() != InstallStatus.DOWNLOADING && i.installStatus() != InstallStatus.PENDING) update("available", 0);
            } else if (asked) update("current", 0);
        }).addOnFailureListener(e -> { if (asked) update("error", 0); });
    }

    private void toStore() {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + getPackageName()))); } catch (Exception ignored) { }
    }

    /* ---------- Push ---------- */
    private void push(String state, String error) { js("window.onPush&&onPush({state:'" + state + "',error:" + JSONObject.quote(error == null ? "" : error) + "})"); }

    private void setupPush(String config) {
        try {
            JSONObject c = new JSONObject(config);
            String url = c.getString("push_url");
            api.store.put("firebase", c.getJSONObject("firebase").toString());
            if (!App.initFirebase(getApplication())) { push("error", "Die Firebase-Angaben in Home Assistant sind unvollständig."); return; }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(io, t -> {
                if (!t.isSuccessful()) { push("error", "Google nimmt die Anmeldung gerade nicht an."); return; }
                try { api.register(t.getResult(), url); push("ok", null); }
                catch (Exception e) { push("error", e.getMessage()); }
            });
        } catch (Exception e) {
            push("error", "Push ließ sich nicht einrichten.");
        }
    }

    private void open(Intent i) { h.post(() -> { try { startActivity(i); } catch (Exception e) { js("toast('Dafür fehlt eine passende App.')"); } }); }

    /* ---------- Brücke zur Oberfläche ---------- */
    private class Bridge {
        @JavascriptInterface public void ready() {
            h.post(() -> {
                ready = true;
                if (web == null) return;
                insets(web.getRootWindowInsets());
                List<String> q = new ArrayList<>(queue);
                queue.clear();
                for (String c : q) web.evaluateJavascript(c, null);
            });
        }

        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
        }

        @JavascriptInterface public String deviceInfo() { return "Android " + Build.VERSION.RELEASE + " · " + Build.MANUFACTURER + " " + Build.MODEL; }

        @JavascriptInterface public String state() {
            try {
                String w = api.store.get("webhook");
                return new JSONObject().put("base", api.base()).put("loggedIn", api.loggedIn()).put("webhook", w == null ? "" : w).put("notif", getSystemService(android.app.NotificationManager.class).areNotificationsEnabled()).toString();
            } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface public void login(String raw) {
            io.execute(() -> {
                try {
                    String base = Api.checkAddress(raw);
                    Api.probe(base);
                    h.post(() -> startActivityForResult(new Intent(MainActivity.this, LoginActivity.class).putExtra("base", base), REQ_LOGIN));
                } catch (Exception e) { MainActivity.this.login(false, e.getMessage()); }
            });
        }

        @JavascriptInterface public void token() {
            io.execute(() -> {
                try { js("onToken({ok:true,access:" + JSONObject.quote(api.token()) + "})"); }
                catch (Api.AuthException e) { js("onToken({ok:false,reason:'auth'})"); }
                catch (Exception e) { js("onToken({ok:false,reason:'net'})"); }
            });
        }

        @JavascriptInterface public void dropAccess() { Api.dropAccess(); }

        /** Zugang abgelaufen: Anmeldung vergessen, Chats bleiben für dieselbe Person erhalten. */
        @JavascriptInterface public void forget() { String b = api.base(); api.store.clear(); api.store.put("base", b); }

        @JavascriptInterface public void logout() {
            io.execute(() -> {
                getSystemService(android.app.NotificationManager.class).cancelAll();
                outbox.clear();
                backdrop.clear();
                try { FirebaseMessaging.getInstance().deleteToken(); } catch (Exception ignored) { }
                api.logout();
            });
        }

        @JavascriptInterface public void pick(String kind) {
            h.post(() -> {
                try {
                    if ("camera".equals(kind)) {
                        File f = new File(getCacheDir(), "kamera/foto.jpg");
                        f.getParentFile().mkdirs();
                        photo = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".dateien", f);
                        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        i.setClipData(ClipData.newRawUri("", photo));
                        startActivityForResult(i, REQ_CAMERA);
                    } else if ("video".equals(kind)) {
                        video.cancel();
                        dropFilms(null);
                        films().mkdirs();
                        film = "video" + System.currentTimeMillis() + ".mp4";
                        Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".dateien", new File(films(), film));
                        Intent i = new Intent(MediaStore.ACTION_VIDEO_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u)
                                .putExtra(MediaStore.EXTRA_DURATION_LIMIT, Video.MAX_SECONDS).putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
                                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        i.setClipData(ClipData.newRawUri("", u));
                        startActivityForResult(i, REQ_VIDEO);
                    } else choose(kind, REQ_PICK);
                } catch (Exception e) { js("toast('Dafür fehlt eine passende App.')"); }
            });
        }

        private void choose(String kind, int req) {
            if ("photo".equals(kind) && Build.VERSION.SDK_INT >= 33) {
                startActivityForResult(new Intent(MediaStore.ACTION_PICK_IMAGES).putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 10), req);
                return;
            }
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            if ("photo".equals(kind)) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
            startActivityForResult(i, req);
        }

        /** Auswahl für den Dateibereich: Fotos bleiben unverändert. */
        @JavascriptInterface public void pickRaw(String kind) {
            h.post(() -> { try { choose(kind, REQ_RAW); } catch (Exception e) { js("toast('Dafür fehlt eine passende App.')"); } });
        }

        @JavascriptInterface public void uploadFile(String id, String area, String path) {
            uploads.execute(() -> {
                String q = JSONObject.quote(id);
                try {
                    JSONObject m = outbox.meta(id);
                    api.store(outbox.file(id), m.getString("name"), m.getString("mime"), area, path, p -> js("onFileUp({id:" + q + ",state:'progress',pct:" + p + "})"));
                    js("onFileUp({id:" + q + ",state:'done'})");
                } catch (Api.Rejected e) {
                    js("onFileUp({id:" + q + ",state:'error',error:" + JSONObject.quote(e.getMessage()) + "})");
                } catch (Exception e) { js("onFileUp({id:" + q + ",state:'error'})"); }
            });
        }

        @JavascriptInterface public void dropVideo() { h.post(() -> { video.cancel(); awake(false); dropFilms(null); }); }

        @JavascriptInterface public void recStart() {
            h.post(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) recorder.start();
                else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            });
        }

        @JavascriptInterface public void recStop() { h.post(() -> recorder.finish()); }

        @JavascriptInterface public void recCancel() { h.post(() -> { recorder.cancel(); awake(false); }); }

        /** Sucht den aktuellen Standort und meldet ihn über onLoc. */
        @JavascriptInterface public void locate() {
            h.post(() -> {
                if (Locator.allowed(MainActivity.this)) locator.start();
                else requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC);
            });
        }

        @JavascriptInterface public void locStop() { h.post(() -> locator.stop()); }

        @JavascriptInterface public void locSettings() { open(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); }

        /** Öffnet die Karten-App, ohne eine solche App die Karte im Browser. */
        @JavascriptInterface public void openMap(double lat, double lon) {
            String p = String.format(Locale.ROOT, "%.6f,%.6f", lat, lon), s = p.replace(',', '/');
            h.post(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + p + "?q=" + p + "(Standort)"))); }
                catch (Exception e) { openUrl("https://www.openstreetmap.org/?mlat=" + s.replace("/", "&mlon=") + "#map=16/" + s); }
            });
        }

        @JavascriptInterface public void appSettings() { open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }

        @JavascriptInterface public void pickBg(String page) {
            h.post(() -> {
                bgPage = "list".equals(page) ? "list" : "chat";
                Intent i = Build.VERSION.SDK_INT >= 33 ? new Intent(MediaStore.ACTION_PICK_IMAGES) : new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(i.setType("image/*"), REQ_BG); } catch (Exception e) { js("toast('Dafür fehlt eine passende App.')"); }
            });
        }

        @JavascriptInterface public String bgImage(String id) { return backdrop.data(id); }

        @JavascriptInterface public void dropBg(String id) { backdrop.drop(id); }

        @JavascriptInterface public void upload(String id, int conv) {
            uploads.execute(() -> {
                String q = JSONObject.quote(id);
                try {
                    JSONObject m = outbox.meta(id);
                    String att = api.upload(outbox.file(id), m.getString("name"), m.getString("mime"), conv, p -> js("onUpload({id:" + q + ",state:'progress',pct:" + p + "})"));
                    js("onUpload({id:" + q + ",state:'done',att:" + JSONObject.quote(att) + "})");
                } catch (Api.Rejected | java.nio.file.NoSuchFileException e) {
                    js("onUpload({id:" + q + ",state:'error',code:'server',error:" + JSONObject.quote(e instanceof Api.Rejected ? e.getMessage() : "Die Datei ist nicht mehr da.") + "})");
                } catch (Exception e) { js("onUpload({id:" + q + ",state:'error',code:'net'})"); }
            });
        }

        @JavascriptInterface public void dropFile(String id) { outbox.drop(id); }

        @JavascriptInterface public void setupPush(String config) { io.execute(() -> MainActivity.this.setupPush(config)); }

        @JavascriptInterface public void clearNotif(int conv) { Notif.clear(MainActivity.this, conv); }

        @JavascriptInterface public void requestNotif() {
            h.post(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                        && (!getPreferences(MODE_PRIVATE).getBoolean("gefragt", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("gefragt", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                } else notifSettings();
            });
        }

        @JavascriptInterface public void notifSettings() { open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); }

        @JavascriptInterface public void download(String url, String name, String mime) {
            h.post(() -> {
                try {
                    String n = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").replaceFirst("^\\.+", "");
                    if (!url.startsWith(api.base() + "/")) return;
                    getSystemService(DownloadManager.class).enqueue(new DownloadManager.Request(Uri.parse(url)).setTitle(n).setMimeType(mime.isEmpty() ? null : mime)
                            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                            .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, n.isEmpty() ? "Datei" : n));
                    js("toast('Wird in „Downloads“ gespeichert.')");
                } catch (Exception e) { js("toast('Speichern hat nicht geklappt.')"); }
            });
        }

        @JavascriptInterface public void openUrl(String u) { if (u.startsWith("https://") || u.startsWith("http://")) open(new Intent(Intent.ACTION_VIEW, Uri.parse(u)).addCategory(Intent.CATEGORY_BROWSABLE)); }

        @JavascriptInterface public void copy(String t) {
            h.post(() -> {
                getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Nachricht", t));
                if (Build.VERSION.SDK_INT < 33) js("toast('Kopiert')");
            });
        }

        @JavascriptInterface public void share(String title, String text) {
            open(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text), title));
        }

        @JavascriptInterface public void tick() { h.post(() -> web.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)); }

        @JavascriptInterface public void checkUpdate() { h.post(() -> MainActivity.this.checkUpdate(true)); }

        @JavascriptInterface public void loadUpdate() {
            h.post(() -> {
                if (updateInfo == null) { toStore(); return; }
                try { updates.startUpdateFlow(updateInfo, MainActivity.this, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build()).addOnCompleteListener(t -> updateInfo = null); }
                catch (Exception e) { toStore(); }
            });
        }

        @JavascriptInterface public void installUpdate() { h.post(() -> updates.completeUpdate()); }
    }
}
