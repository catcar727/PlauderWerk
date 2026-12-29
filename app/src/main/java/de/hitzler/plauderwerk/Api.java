package de.hitzler.plauderwerk;

import android.content.Context;
import android.net.Uri;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;

/** Anfragen an Home Assistant. Alle Methoden blockieren und gehören in einen eigenen Thread. */
final class Api {
    static final String APP_ID = "de.hitzler.plauderwerk";
    static final String REDIRECT_PATH = "/plauderwerk-anmeldung";

    static final class AuthException extends IOException {
        AuthException() { super("Anmeldung abgelaufen"); }
    }

    record Response(int code, String body) {
        boolean ok() { return code >= 200 && code < 300; }
    }

    interface Progress { void at(int percent); }

    private static final Object LOCK = new Object();
    private static String access;
    private static long accessUntil;

    private final Context ctx;
    final Store store;

    Api(Context c) { ctx = c.getApplicationContext(); store = new Store(ctx); }

    String base() { String b = store.get("base"); return b == null ? "" : b; }

    boolean loggedIn() { return store.get("refresh") != null; }

    /** Prüft die Adresse. Ohne Verschlüsselung nur im Heimnetz, sonst liefe der Zugang offen durchs Internet. */
    static String checkAddress(String raw) throws IOException {
        URI u;
        try { u = new URI(raw.trim()); } catch (Exception e) { throw new IOException("Diese Adresse ist nicht gültig."); }
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT), host = u.getHost();
        if (host == null || u.getUserInfo() != null || !(scheme.equals("https") || scheme.equals("http")))
            throw new IOException("Diese Adresse ist nicht gültig.");
        host = host.toLowerCase(Locale.ROOT);
        if (scheme.equals("http") && !isLocal(host)) throw new IOException("Diese Adresse ist nicht verschlüsselt. Nimm eine, die mit https beginnt.");
        int port = u.getPort();
        if (port == (scheme.equals("https") ? 443 : 80)) port = -1;
        return scheme + "://" + host + (port > 0 ? ":" + port : "");
    }

    static boolean isLocal(String h) {
        if (h.matches("(10|127)(\\.\\d{1,3}){3}") || h.matches("192\\.168(\\.\\d{1,3}){2}") || h.matches("172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}")) return true;
        return !h.contains(".") && !h.contains(":") || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".home.arpa") || h.endsWith(".fritz.box");
    }

    static Response request(String method, String url, String bearer, String type, byte[] body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setRequestMethod(method);
            c.setConnectTimeout(8000);
            c.setReadTimeout(12000);
            c.setInstanceFollowRedirects(false);
            if (bearer != null) c.setRequestProperty("Authorization", "Bearer " + bearer);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", type);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream o = c.getOutputStream()) { o.write(body); }
            }
            return read(c);
        } finally {
            c.disconnect();
        }
    }

    private static Response read(HttpURLConnection c) throws IOException {
        int code = c.getResponseCode();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream()) {
            byte[] b = new byte[8192];
            int n;
            while (in != null && (n = in.read(b)) > 0 && out.size() < 2_000_000) out.write(b, 0, n);
        }
        return new Response(code, out.toString("UTF-8"));
    }

    private static byte[] form(String... kv) {
        Uri.Builder b = new Uri.Builder();
        for (int i = 0; i < kv.length; i += 2) b.appendQueryParameter(kv[i], kv[i + 1]);
        String q = b.build().getEncodedQuery();
        return (q == null ? "" : q).getBytes(StandardCharsets.UTF_8);
    }

    private static final String FORM = "application/x-www-form-urlencoded", JSON = "application/json";

    /** Antwortet unter der Adresse ein Home Assistant? */
    static void probe(String base) throws IOException {
        Response r;
        try { r = request("GET", base + "/auth/providers", null, null, null); }
        catch (IOException e) { throw new IOException("Ich erreiche diese Adresse nicht. Prüfe die Schreibweise und deine Verbindung."); }
        if (!r.ok() || !r.body.contains("\"type\"")) throw new IOException("Unter dieser Adresse antwortet kein Home Assistant.");
    }

    /** Tauscht den Code der Anmeldeseite gegen den dauerhaften Zugang. */
    void finishLogin(String base, String code) throws Exception {
        Response r = request("POST", base + "/auth/token", null, FORM, form("grant_type", "authorization_code", "code", code, "client_id", base + "/"));
        if (!r.ok()) throw new IOException("Home Assistant hat die Anmeldung abgelehnt.");
        JSONObject o = new JSONObject(r.body);
        synchronized (LOCK) {
            store.clear();
            if (!store.put("base", base) || !store.put("refresh", o.getString("refresh_token"))) {
                store.clear();
                throw new IOException("Der Zugang lässt sich auf diesem Handy nicht sicher speichern.");
            }
            keep(o);
        }
    }

    private static void keep(JSONObject o) throws Exception {
        access = o.getString("access_token");
        accessUntil = System.currentTimeMillis() + (o.optLong("expires_in", 1800) - 90) * 1000;
    }

    static void dropAccess() { synchronized (LOCK) { access = null; } }

    String token() throws IOException {
        synchronized (LOCK) {
            String refresh = store.get("refresh");
            if (refresh == null) throw new AuthException();
            if (access != null && System.currentTimeMillis() < accessUntil) return access;
            Response r = request("POST", base() + "/auth/token", null, FORM, form("grant_type", "refresh_token", "refresh_token", refresh, "client_id", base() + "/"));
            if (r.code == 400 && r.body.contains("invalid_grant")) throw new AuthException();
            if (!r.ok()) throw new IOException("HTTP " + r.code);
            try { keep(new JSONObject(r.body)); } catch (Exception e) { throw new IOException(e); }
            return access;
        }
    }

    /** Beendet den Zugang auch in Home Assistant. */
    void logout() {
        String base = base(), refresh = store.get("refresh");
        synchronized (LOCK) { access = null; store.clear(); }
        if (refresh != null) try { request("POST", base + "/auth/revoke", null, FORM, form("token", refresh)); } catch (IOException ignored) { }
    }

    /** Text zu einem Push-Signal holen. */
    JSONObject message(String id) throws Exception {
        String url = base() + "/api/plauderwerk/message/" + Uri.encode(id);
        Response r = request("GET", url, token(), null, null);
        if (r.code == 401) { dropAccess(); r = request("GET", url, token(), null, null); }
        return r.ok() ? new JSONObject(r.body) : null;
    }

    /** Meldet dieses Handy für Push an, wenn sich etwas geändert hat oder Home Assistant es nicht mehr kennt. */
    void register(String pushToken, String pushUrl) throws Exception {
        String version = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        String mark = pushToken + "|" + pushUrl + "|" + version, hook = store.get("webhook");
        if (hook != null && mark.equals(store.get("registered"))) {
            Response r = webhook(new JSONObject().put("type", "get_config"));
            if (r.ok() && r.body.trim().startsWith("{")) return;
        }
        String device = store.get("device");
        if (device == null) store.put("device", device = UUID.randomUUID().toString().replace("-", ""));
        // Der Zusatz macht den Namen eindeutig: gleiche Handymodelle würden sonst die Meldungen des anderen bekommen.
        JSONObject o = new JSONObject().put("app_id", APP_ID).put("app_name", "PlauderWerk").put("app_version", version)
                .put("device_id", device).put("device_name", "PlauderWerk " + Build.MODEL + " " + device.substring(0, 6))
                .put("manufacturer", Build.MANUFACTURER).put("model", Build.MODEL).put("os_name", "Android")
                .put("os_version", Build.VERSION.RELEASE).put("supports_encryption", false)
                .put("app_data", new JSONObject().put("push_token", pushToken).put("push_url", pushUrl));
        Response r = request("POST", base() + "/api/mobile_app/registrations", token(), JSON, o.toString().getBytes(StandardCharsets.UTF_8));
        if (!r.ok()) throw new IOException("Home Assistant hat das Handy nicht angenommen (" + r.code + ").");
        store.put("webhook", new JSONObject(r.body).getString("webhook_id"));
        store.put("registered", mark);
        store.put("push_url", pushUrl);
    }

    Response webhook(JSONObject o) throws IOException {
        String hook = store.get("webhook");
        if (hook == null) throw new IOException("Nicht angemeldet");
        return request("POST", base() + "/api/webhook/" + hook, null, JSON, o.toString().getBytes(StandardCharsets.UTF_8));
    }

    /** Knopf oder Antwort aus einer Meldung. */
    boolean action(String action, String reply) {
        try {
            JSONObject d = new JSONObject().put("action", action);
            if (reply != null) d.put("reply_text", reply);
            return webhook(new JSONObject().put("type", "fire_event").put("data",
                    new JSONObject().put("event_type", "mobile_app_notification_action").put("event_data", d))).ok();
        } catch (Exception e) {
            return false;
        }
    }

    /** Lädt eine Datei hoch und gibt die Kennung des Anhangs zurück. */
    String upload(File f, String name, String mime, int conv, Progress p) throws Exception {
        return send("/api/ha_chat/upload", f, name, mime, p, "conversation_id", String.valueOf(conv));
    }

    /** Lädt eine Datei in den Dateibereich und gibt ihren Namen dort zurück. */
    String store(File f, String name, String mime, String area, String path, Progress p) throws Exception {
        return send("/api/plauderwerk/files", f, name, mime, p, "area", area, "path", path);
    }

    private String send(String to, File f, String name, String mime, Progress p, String... fields) throws Exception {
        String line = "plauderwerk" + UUID.randomUUID();
        StringBuilder first = new StringBuilder();
        for (int i = 0; i < fields.length; i += 2)
            first.append("--").append(line).append("\r\nContent-Disposition: form-data; name=\"").append(fields[i]).append("\"\r\n\r\n").append(fields[i + 1]).append("\r\n");
        byte[] head = (first + "--" + line + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + name.replaceAll("[\"\\\\\\p{Cntrl}]", "_")
                + "\"\r\nContent-Type: " + mime.replaceAll("[^\\w.+/-]", "") + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] tail = ("\r\n--" + line + "--\r\n").getBytes(StandardCharsets.UTF_8);
        HttpURLConnection c = (HttpURLConnection) new URL(base() + to).openConnection();
        try {
            c.setRequestMethod("POST");
            c.setConnectTimeout(10000);
            c.setReadTimeout(60000);
            c.setRequestProperty("Authorization", "Bearer " + token());
            c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + line);
            c.setDoOutput(true);
            long size = f.length(), sent = 0;
            c.setFixedLengthStreamingMode(head.length + size + tail.length);
            try (OutputStream o = c.getOutputStream(); InputStream in = new FileInputStream(f)) {
                o.write(head);
                byte[] b = new byte[64 * 1024];
                int n, last = -1;
                while ((n = in.read(b)) > 0) {
                    o.write(b, 0, n);
                    sent += n;
                    int pct = (int) (sent * 100 / Math.max(1, size));
                    if (pct != last) p.at(last = pct);
                }
                o.write(tail);
            }
            Response r = read(c);
            if (r.code == 401) { dropAccess(); throw new IOException("401"); }
            if (r.ok()) return new JSONObject(r.body).getString("id");
            if (r.code >= 500) throw new IOException("HTTP " + r.code);
            String m = null;
            try { m = new JSONObject(r.body).optString("message", null); } catch (Exception ignored) { }
            throw new Rejected(m != null ? m : r.code == 413 ? "Die Datei ist zu groß." : "Home Assistant hat die Datei abgelehnt.");
        } finally {
            c.disconnect();
        }
    }

    /** Endgültig abgelehnt, ein neuer Versuch hilft nicht. */
    static final class Rejected extends Exception {
        Rejected(String m) { super(m); }
    }
}
