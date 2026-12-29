package de.hitzler.plauderwerk;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.security.SecureRandom;

/** Zeigt die Anmeldeseite von Home Assistant. Zurück kommt nur ein einmaliger Code, nie das Passwort. */
public class LoginActivity extends Activity {
    private WebView web;
    private String base, state;
    private boolean done;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        base = getIntent().getStringExtra("base");
        if (base == null) { finish(); return; }
        byte[] r = new byte[16];
        new SecureRandom().nextBytes(r);
        state = b != null ? b.getString("state") : hex(r);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
                if (!q.isForMainFrame()) return false;
                if (caught(q.getUrl())) return true;
                if (same(q.getUrl())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, q.getUrl())); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest q, WebResourceError e) {
                if (q.isForMainFrame() && !done) end(null, "Die Anmeldeseite ließ sich nicht laden.");
            }
            @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
                h.cancel();
                if (!done) end(null, "Das Sicherheitszertifikat dieser Adresse ist nicht gültig.");
            }
        });
        FrameLayout f = new FrameLayout(this);
        f.setBackgroundColor(Color.BLACK);
        f.addView(web);
        f.setOnApplyWindowInsetsListener((v, i) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(x.left, x.top, x.right, x.bottom);
            }
            return i;
        });
        setContentView(f);
        web.loadUrl(Uri.parse(base + "/auth/authorize").buildUpon().appendQueryParameter("response_type", "code")
                .appendQueryParameter("client_id", base + "/").appendQueryParameter("redirect_uri", base + Api.REDIRECT_PATH)
                .appendQueryParameter("state", state).build().toString());
    }

    private static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    @Override
    protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("state", state); }

    private boolean same(Uri u) {
        Uri a = Uri.parse(base);
        return a.getScheme().equals(u.getScheme()) && a.getEncodedAuthority().equalsIgnoreCase(u.getEncodedAuthority());
    }

    private boolean caught(Uri u) {
        if (!same(u) || !Api.REDIRECT_PATH.equals(u.getPath())) return false;
        String code = u.getQueryParameter("code");
        if (code == null || !state.equals(u.getQueryParameter("state"))) end(null, "Die Anmeldung ist fehlgeschlagen. Versuche es noch einmal.");
        else end(code, null);
        return true;
    }

    private void end(String code, String error) {
        if (done) return;
        done = true;
        setResult(code != null ? RESULT_OK : RESULT_CANCELED, new Intent().putExtra("code", code).putExtra("base", base).putExtra("error", error));
        finish();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            // Auf der Anmeldeseite bleibt nichts zurück, der Zugang liegt nur verschlüsselt im Speicher der App.
            CookieManager.getInstance().removeAllCookies(null);
            WebStorage.getInstance().deleteOrigin(base);
            web.destroy();
        }
        super.onDestroy();
    }
}
