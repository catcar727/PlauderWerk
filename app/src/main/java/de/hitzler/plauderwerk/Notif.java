package de.hitzler.plauderwerk;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class Notif {
    static final String REPLY = "antwort";
    private static final int ID = 1;

    static void channels(Context c) {
        NotificationChannel chat = new NotificationChannel("chat", "Nachrichten", NotificationManager.IMPORTANCE_HIGH);
        NotificationChannel prio = new NotificationChannel("wichtig", "Wichtige Nachrichten", NotificationManager.IMPORTANCE_HIGH);
        for (NotificationChannel n : new NotificationChannel[]{chat, prio}) {
            n.enableVibration(true);
            n.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            nm(c).createNotificationChannel(n);
        }
    }

    static NotificationManager nm(Context c) { return c.getSystemService(NotificationManager.class); }

    static int conv(String tag) {
        Matcher m = Pattern.compile("ha_chat_(\\d{1,9})(_prio)?").matcher(tag == null ? "" : tag);
        return m.matches() ? Integer.parseInt(m.group(1)) : 0;
    }

    static void clear(Context c, String tag) { nm(c).cancel(tag, ID); }

    static void clear(Context c, int conv) { clear(c, "ha_chat_" + conv); clear(c, "ha_chat_" + conv + "_prio"); }

    /** Kurze, stille Rückmeldung nach einer Antwort. Beendet auch das Warte-Symbol im Antwortfeld. */
    static void done(Context c, String tag, boolean ok) {
        Notification.Builder b = base(c, tag, "chat").setOnlyAlertOnce(true)
                .setContentTitle(ok ? "Erledigt" : "Das hat nicht geklappt")
                .setContentText(ok ? "" : "Keine Verbindung. Tippe hier und versuche es in der App.");
        if (ok) b.setTimeoutAfter(1200);
        nm(c).notify(tag, ID, b.build());
    }

    private static Notification.Builder base(Context c, String tag, String channel) {
        Intent i = new Intent(c, MainActivity.class).setAction("chat." + tag).putExtra("conv", conv(tag))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return new Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_stat).setColor(0xFFE8B04B).setAutoCancel(true)
                .setShowWhen(true).setCategory(Notification.CATEGORY_MESSAGE)
                .setContentIntent(PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    static void show(Context c, String tag, JSONObject payload) {
        String title = "PlauderWerk", text = "Neue Nachricht";
        JSONArray acts = null;
        if (payload != null) {
            title = payload.optString("title", title).replaceFirst("^(❗ )?Home( – Messages)?( · Home)?(?= |$)", "$1Haus");
            text = payload.optString("message", text);
            JSONObject d = payload.optJSONObject("data");
            if (d != null) acts = d.optJSONArray("actions");
        }
        if (title.isEmpty()) title = "PlauderWerk";
        Notification hidden = base(c, tag, "chat").setContentTitle("PlauderWerk").setContentText("Neue Nachricht").build();
        Notification.Builder b = base(c, tag, tag.endsWith("_prio") ? "wichtig" : "chat").setContentTitle(title).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden);
        for (int i = 0; acts != null && i < Math.min(3, acts.length()); i++) {
            JSONObject a = acts.optJSONObject(i);
            if (a == null || a.optString("action").isEmpty()) continue;
            boolean input = "textInput".equals(a.optString("behavior"));
            Intent in = new Intent(c, ActionReceiver.class).setAction(tag + "/" + a.optString("action"))
                    .putExtra("tag", tag).putExtra("action", a.optString("action"));
            int mutable = input && Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : input ? 0 : PendingIntent.FLAG_IMMUTABLE;
            Notification.Action.Builder ab = new Notification.Action.Builder((Icon) null, a.optString("title"),
                    PendingIntent.getBroadcast(c, 0, in, PendingIntent.FLAG_UPDATE_CURRENT | mutable));
            // Knöpfe wie „Garagentor schließen“ erst nach dem Entsperren
            if (Build.VERSION.SDK_INT >= 31 && !input) ab.setAuthenticationRequired(true);
            if (input) ab.addRemoteInput(new RemoteInput.Builder(REPLY).setLabel(a.optString("textInputPlaceholder", "Nachricht")).build())
                    .setSemanticAction(Notification.Action.SEMANTIC_ACTION_REPLY).setAllowGeneratedReplies(true);
            b.addAction(ab.build());
        }
        nm(c).notify(tag, ID, b.build());
    }
}
