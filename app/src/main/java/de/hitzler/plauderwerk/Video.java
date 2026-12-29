package de.hitzler.plauderwerk;

import android.content.Context;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.effect.Presentation;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.IntConsumer;

/** Macht ein aufgenommenes Video klein genug zum Verschicken: 720p in H.264, das spielt auch jeder Browser. */
@OptIn(markerClass = UnstableApi.class)
final class Video {
    static final int MAX_SECONDS = 180;
    private static final int SIDE = 720, BITRATE = 3_500_000;
    private final Handler h = new Handler(Looper.getMainLooper());
    private Transformer t;

    /** Im Hauptthread aufrufen. done bekommt die kleinere Datei, oder das Original, wenn das Verkleinern nicht geht. */
    void shrink(Context c, File in, File out, IntConsumer progress, Consumer<File> done) {
        cancel();
        try {
            int side = shortSide(in);
            Effects fx = side > 0 && side <= SIDE ? Effects.EMPTY : new Effects(List.of(), List.of(Presentation.createForShortSide(SIDE)));
            EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(in))).setEffects(fx).build();
            Composition all = new Composition.Builder(new EditedMediaItemSequence.Builder(item).build())
                    .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL).build();
            Transformer x = new Transformer.Builder(c)
                    .setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .setEncoderFactory(new DefaultEncoderFactory.Builder(c)
                            .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(BITRATE).build()).build())
                    .addListener(new Transformer.Listener() {
                        @Override public void onCompleted(Composition k, ExportResult r) {
                            t = null;
                            boolean smaller = out.length() > 0 && out.length() < in.length();
                            (smaller ? in : out).delete();
                            done.accept(smaller ? out : in);
                        }
                        @Override public void onError(Composition k, ExportResult r, ExportException e) { t = null; out.delete(); done.accept(in); }
                    }).build();
            t = x;
            x.start(all, out.getPath());
            ProgressHolder p = new ProgressHolder();
            h.postDelayed(new Runnable() {
                @Override public void run() {
                    if (t != x) return;
                    if (x.getProgress(p) == Transformer.PROGRESS_STATE_AVAILABLE) progress.accept(p.progress);
                    h.postDelayed(this, 300);
                }
            }, 300);
        } catch (RuntimeException e) {
            cancel();
            out.delete();
            done.accept(in);
        }
    }

    void cancel() { Transformer x = t; t = null; if (x != null) x.cancel(); }

    private static int shortSide(File f) {
        try (MediaMetadataRetriever m = new MediaMetadataRetriever()) {
            m.setDataSource(f.getPath());
            return Math.min(Integer.parseInt(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)), Integer.parseInt(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)));
        } catch (Exception e) { return 0; }
    }

    static Bitmap thumb(File f) {
        try (MediaMetadataRetriever m = new MediaMetadataRetriever()) {
            m.setDataSource(f.getPath());
            return m.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 360, 360);
        } catch (Exception e) { return null; }
    }

    /** Löscht den Aufnahmeort, den die Kamera in die Datei schreibt. Größe und Aufbau bleiben gleich. */
    static void dropLocation(File f) throws IOException {
        try (RandomAccessFile r = new RandomAccessFile(f, "rw")) { boxes(r, 0, r.length(), 0); }
    }

    private static void boxes(RandomAccessFile r, long at, long end, int depth) throws IOException {
        while (at + 8 <= end) {
            r.seek(at);
            long size = r.readInt() & 0xffffffffL;
            int type = r.readInt(), head = 8;
            if (size == 1) { size = r.readLong(); head = 16; } else if (size == 0) size = end - at;
            if (size < head || at + size > end) return;
            switch (type) {
                case 0x6d6f6f76: case 0x7472616b: case 0x75647461: // moov, trak, udta
                    if (depth < 4) boxes(r, at + head, at + size, depth + 1);
                    break;
                case 0xa978797a: case 0x6c6f6369: // ©xyz, loci
                    if (size > 65536) return;
                    r.seek(at + 4);
                    r.writeInt(0x66726565); // free
                    r.seek(at + head);
                    r.write(new byte[(int) (size - head)]);
                    break;
                default:
            }
            at += size;
        }
    }
}
