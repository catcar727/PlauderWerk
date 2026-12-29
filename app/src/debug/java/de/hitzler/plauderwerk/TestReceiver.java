package de.hitzler.plauderwerk;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import java.util.HashMap;
import java.util.Map;

/** Nur in der Testversion: ersetzt Firebase, das auf dem simulierten Handy fehlt. Aufruf über adb. */
public class TestReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        PendingResult r = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                String token = i.getStringExtra("token");
                if (token != null) { new Api(app).register(token, "http://127.0.0.1:8123/api/plauderwerk/push"); Log.i("PWTEST", "angemeldet"); }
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
