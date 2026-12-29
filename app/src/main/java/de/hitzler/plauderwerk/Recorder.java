package de.hitzler.plauderwerk;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.File;
import java.util.Locale;
import java.util.function.Consumer;

/** Nimmt Sprachnachrichten auf. Alle Aufrufe im Hauptthread. */
final class Recorder {
    static final long MAX_MS = 10 * 60_000;
    private final Context c;
    private final Outbox outbox;
    private final Consumer<String> out;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final AudioManager audio;
    private final AudioFocusRequest focus;
    private final Runnable tick = this::tick;
    private MediaRecorder r;
    private File f;
    private long since;

    /** out bekommt fertige Aufrufe für die Oberfläche. */
    Recorder(Context ctx, Outbox o, Consumer<String> js) {
        c = ctx;
        outbox = o;
        out = js;
        audio = c.getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                // Ein Anruf oder eine andere App braucht den Ton: Aufnahme beenden und behalten
                .setOnAudioFocusChangeListener(x -> { if (x < 0) finish(); }, h).build();
    }

    boolean running() { return r != null; }

    /** Die Erlaubnis für das Mikrofon hat MainActivity vorher geprüft. */
    @SuppressLint("MissingPermission")
    void start() {
        if (r != null) return;
        f = new File(c.getCacheDir(), "aufnahme.m4a");
        MediaRecorder m = null;
        try {
            m = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(c) : old();
            audio.requestAudioFocus(focus);
            m.setAudioSource(MediaRecorder.AudioSource.MIC);
            m.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            m.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            m.setAudioChannels(1);
            m.setAudioSamplingRate(44100);
            m.setAudioEncodingBitRate(64000);
            m.setOutputFile(f);
            m.prepare();
            m.start();
            r = m;
            since = SystemClock.elapsedRealtime();
            out.accept("onRec({state:'on'})");
            h.postDelayed(tick, 100);
        } catch (Exception e) {
            if (m != null) m.release();
            audio.abandonAudioFocusRequest(focus);
            f.delete();
            out.accept("onRec({state:'error'})");
        }
    }

    @SuppressWarnings("deprecation")
    private static MediaRecorder old() { return new MediaRecorder(); }

    private void tick() {
        if (r == null) return;
        long ms = SystemClock.elapsedRealtime() - since;
        if (ms >= MAX_MS) { finish(); return; }
        int level = 0;
        try { level = (int) Math.min(100, Math.sqrt(r.getMaxAmplitude() / 32767.0) * 100); } catch (RuntimeException ignored) { }
        out.accept("onRec({state:'level',level:" + level + ",ms:" + ms + "})");
        h.postDelayed(tick, 100);
    }

    /** Beendet die Aufnahme. Gibt zurück, ob dabei eine brauchbare Datei entstand. */
    private boolean stop() {
        h.removeCallbacks(tick);
        boolean good = true;
        try { r.stop(); } catch (RuntimeException e) { good = false; }
        r.release();
        r = null;
        audio.abandonAudioFocusRequest(focus);
        return good;
    }

    /** Beendet die Aufnahme und übergibt sie der Oberfläche. Die entscheidet, ob sie gesendet wird. */
    void finish() {
        if (r == null) return;
        long ms = SystemClock.elapsedRealtime() - since;
        if (!stop() || ms < 700) { f.delete(); out.accept("onRec({state:'short'})"); return; }
        long s = Math.max(1, Math.round(ms / 1000.0));
        try {
            // Die Dauer steht im Namen, damit sie ohne Laden der Datei sichtbar ist (app.js, voiceSec)
            JSONObject o = outbox.adopt(f, String.format(Locale.ROOT, "Sprachnachricht %dm%02ds.m4a", s / 60, s % 60), "audio/mp4", null);
            out.accept("onRec({state:'done',file:" + o + "})");
        } catch (Exception e) {
            f.delete();
            out.accept("onRec({state:'error'})");
        }
    }

    void cancel() {
        if (r == null) return;
        stop();
        f.delete();
    }
}
