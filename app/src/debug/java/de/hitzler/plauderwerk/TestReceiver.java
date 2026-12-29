package de.hitzler.plauderwerk;

import android.app.Notification;
import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import java.io.File;
import java.util.HashMap;
import java.util.Map;

/** Nur in der Testversion: ersetzt Firebase, das auf dem simulierten Handy fehlt. Aufruf über adb. */
public class TestReceiver extends BroadcastReceiver {
    private static Recorder rec;

    /** Aufnehmen und Verkleinern ohne Oberfläche: rec=start oder stop, film=Datei im Zwischenspeicher. */
    private static boolean media(Context c, Intent i) {
        String r = i.getStringExtra("rec"), film = i.getStringExtra("film");
        if (r != null) {
            if (rec == null) rec = new Recorder(c, new Outbox(c), s -> { if (!s.contains("level:0,") || s.contains("ms:1")) Log.i("PWTEST", s); });
            if (r.equals("start")) rec.start(); else rec.finish();
        } else if (film != null) {
            File in = new File(c.getCacheDir(), film);
            new Video().shrink(c, in, new File(c.getCacheDir(), "klein.mp4"), p -> Log.i("PWTEST", "film " + p), f -> new Thread(() -> {
                try {
                    Video.dropLocation(f);
                    boolean thumb = Video.thumb(f) != null;
                    Log.i("PWTEST", "film fertig " + f.getName() + " vorschau " + thumb + " " + new Outbox(c).adopt(f, "Video.mp4", "video/mp4", null));
                } catch (Exception e) { Log.e("PWTEST", "fehler", e); }
            }).start());
        } else return false;
        return true;
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (media(c.getApplicationContext(), i)) return;
        PendingResult r = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                String token = i.getStringExtra("token"), code = i.getStringExtra("code"), reply = i.getStringExtra("reply");
                if (code != null) { new Api(app).finishLogin("http://127.0.0.1:8123", code); Log.i("PWTEST", "zugang"); }
                else if (i.hasExtra("logout")) { new Api(app).logout(); Log.i("PWTEST", "abgemeldet"); }
                else if (reply != null) {
                    // Wie das Antwortfeld in der Meldung: die echte Aktion der angezeigten Meldung auslösen.
                    for (StatusBarNotification n : Notif.nm(app).getActiveNotifications()) {
                        if (!n.getTag().equals(i.getStringExtra("tag"))) continue;
                        for (Notification.Action a : n.getNotification().actions) {
                            if (a.getRemoteInputs() == null) continue;
                            Bundle b = new Bundle();
                            b.putCharSequence(Notif.REPLY, reply);
                            Intent f = new Intent();
                            RemoteInput.addResultsToIntent(a.getRemoteInputs(), f, b);
                            a.actionIntent.send(app, 0, f);
                            Log.i("PWTEST", "antwort");
                        }
                    }
                }
                else if (token != null) { new Api(app).register(token, "http://127.0.0.1:8123/api/plauderwerk/push"); Log.i("PWTEST", "angemeldet"); }
                else {
                    Map<String, String> d = new HashMap<>();
                    for (String k : new String[]{"t", "id", "tag"}) if (i.getStringExtra(k) != null) d.put(k, i.getStringExtra(k));
                    PushService.handle(app, d);
                    Log.i("PWTEST", "signal " + d.get("t"));
                }
            } catch (Exception e) { Log.e("PWTEST", "fehler", e); } finally { r.finish(); }
        }).start();
    }
}
