package de.hitzler.plauderwerk;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/** Antwort oder Knopf direkt in der Meldung. */
public class ActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String tag = i.getStringExtra("tag"), action = i.getStringExtra("action");
        if (tag == null || action == null) return;
        Bundle in = RemoteInput.getResultsFromIntent(i);
        CharSequence text = in == null ? null : in.getCharSequence(Notif.REPLY);
        PendingResult r = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try { Notif.done(app, tag, new Api(app).action(action, text == null ? null : text.toString())); }
            finally { r.finish(); }
        }).start();
    }
}
