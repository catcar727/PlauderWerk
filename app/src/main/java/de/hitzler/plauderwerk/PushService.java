package de.hitzler.plauderwerk;

import android.content.Context;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.util.Map;

/** Empfängt das Signal von Firebase und holt den Text danach direkt aus Home Assistant. */
public class PushService extends FirebaseMessagingService {
    @Override
    public void onNewToken(String token) {
        try {
            Api api = new Api(this);
            String url = api.store.get("push_url");
            if (api.loggedIn() && url != null) api.register(token, url);
        } catch (Exception ignored) {
            // Beim nächsten Öffnen der App meldet sich das Handy ohnehin neu an.
        }
    }

    @Override
    public void onMessageReceived(RemoteMessage m) { handle(this, m.getData()); }

    static void handle(Context c, Map<String, String> d) {
        String tag = d.get("tag"), id = d.get("id");
        if (tag == null || tag.isEmpty()) tag = "ha_chat_meldung";
        if ("clear".equals(d.get("t"))) { Notif.clear(c, tag); return; }
        Api api = new Api(c);
        if (!"msg".equals(d.get("t")) || !api.loggedIn()) return;
        // Offene App zeigt die Nachricht selbst an.
        if (MainActivity.visible && Notif.conv(tag) > 0) return;
        JSONObject payload = null;
        for (int i = 0; i < 2 && payload == null && id != null; i++) {
            try {
                payload = api.message(id);
                break;
            } catch (Api.AuthException e) {
                break;
            } catch (Exception e) {
                try { Thread.sleep(1500); } catch (InterruptedException x) { break; }
            }
        }
        Notif.show(c, tag, payload);
    }
}
