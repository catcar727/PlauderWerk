package de.hitzler.plauderwerk;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import java.util.Locale;
import java.util.function.Consumer;

/** Sucht einmalig den aktuellen Standort, nur bei offener App. Alle Aufrufe im Hauptthread. */
final class Locator {
    private static final long SEARCH_MS = 25_000, FRESH_MS = 30_000;
    private static final float GOOD = 15;
    private final Context c;
    private final Consumer<String> out;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final Runnable late = this::finish;
    private final LocationManager lm;
    private Location best;
    private boolean on;

    // Vor Android 11 haben diese Methoden keinen Inhalt in der Schnittstelle, darum stehen sie hier.
    private final LocationListener listener = new LocationListener() {
        @Override public void onLocationChanged(Location l) { found(l); }
        @Override public void onProviderEnabled(String p) { }
        @Override public void onProviderDisabled(String p) { }
        @SuppressWarnings("deprecation") @Override public void onStatusChanged(String p, int s, Bundle b) { }
    };

    /** js bekommt fertige Aufrufe für die Oberfläche. */
    Locator(Context ctx, Consumer<String> js) {
        c = ctx;
        out = js;
        lm = c.getSystemService(LocationManager.class);
    }

    private static boolean has(Context c, String p) { return c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    static boolean allowed(Context c) { return has(c, Manifest.permission.ACCESS_COARSE_LOCATION); }

    @SuppressLint("MissingPermission")
    void start() {
        stop();
        if (lm == null || !lm.isLocationEnabled()) { out.accept("onLoc({state:'off'})"); return; }
        on = true;
        best = null;
        String[] all = Build.VERSION.SDK_INT >= 31
                ? new String[]{LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}
                : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER};
        int n = 0;
        for (String p : all) {
            // Fehlt ein Anbieter oder reicht die Erlaubnis dafür nicht, helfen die anderen
            try { if (lm.isProviderEnabled(p)) { lm.requestLocationUpdates(p, 1000, 0, listener, Looper.getMainLooper()); n++; } }
            catch (IllegalArgumentException | SecurityException ignored) { }
        }
        if (n == 0) finish(); else h.postDelayed(late, SEARCH_MS);
    }

    private void found(Location l) {
        if (!on || !l.hasAccuracy() || (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1_000_000 > FRESH_MS) return;
        if (best != null && l.getAccuracy() >= best.getAccuracy()) return;
        best = l;
        out.accept(String.format(Locale.ROOT, "onLoc({state:'fix',lat:%.6f,lon:%.6f,acc:%.0f,ts:%.0f,fine:%b})", l.getLatitude(), l.getLongitude(), l.getAccuracy(), l.getTime() / 1000.0, has(c, Manifest.permission.ACCESS_FINE_LOCATION)));
        if (l.getAccuracy() <= GOOD) finish();
    }

    /** Beendet die Suche. Der beste Fund bleibt in der Oberfläche stehen. */
    void finish() {
        if (!on) return;
        stop();
        out.accept("onLoc({state:'end'})");
    }

    void stop() {
        if (!on) return;
        on = false;
        h.removeCallbacks(late);
        lm.removeUpdates(listener);
    }
}
