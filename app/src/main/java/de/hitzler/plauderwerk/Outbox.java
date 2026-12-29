package de.hitzler.plauderwerk;

import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/** Kopien der Dateien, die auf den Versand warten. */
final class Outbox {
    static final long MAX = 100L * 1024 * 1024;
    private static final int SIDE = 2048;
    private final Context c;
    private final File dir;

    Outbox(Context ctx) { c = ctx.getApplicationContext(); dir = new File(c.getFilesDir(), "ausgang"); dir.mkdirs(); }

    File file(String id) { return new File(dir, id.replaceAll("[^a-z0-9]", "")); }

    void drop(String id) { file(id).delete(); new File(dir, file(id).getName() + ".json").delete(); }

    void clear() { File[] l = dir.listFiles(); if (l != null) for (File f : l) f.delete(); }

    JSONObject meta(String id) throws Exception {
        return new JSONObject(new String(java.nio.file.Files.readAllBytes(new File(dir, file(id).getName() + ".json").toPath()), "UTF-8"));
    }

    /** Merkt sich Name und Art einer Datei im Ausgang. */
    private JSONObject note(String id, String name, String mime, String thumb) throws Exception {
        JSONObject o = new JSONObject().put("id", id).put("name", name).put("mime", mime).put("size", file(id).length());
        try (OutputStream w = new FileOutputStream(new File(dir, file(id).getName() + ".json"))) { w.write(o.toString().getBytes("UTF-8")); }
        return thumb == null ? o : o.put("thumb", thumb);
    }

    private static String small(Bitmap b) {
        int m = Math.max(b.getWidth(), b.getHeight());
        Bitmap t = m <= 360 ? b : Bitmap.createScaledBitmap(b, Math.max(1, b.getWidth() * 360 / m), Math.max(1, b.getHeight() * 360 / m), true);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        t.compress(Bitmap.CompressFormat.JPEG, 72, o);
        return "data:image/jpeg;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
    }

    /** Übernimmt eine eigene Aufnahme. Die Datei wird verschoben. */
    JSONObject adopt(File src, String name, String mime, Bitmap thumb) throws Exception {
        if (src.length() > MAX) throw new IOException("Das Video ist zu groß. Nimm ein kürzeres auf.");
        String id = "f" + UUID.randomUUID().toString().replace("-", "");
        if (!src.renameTo(file(id))) throw new IOException("Die Aufnahme lässt sich nicht speichern.");
        try { return note(id, name, mime, thumb == null ? null : small(thumb)); }
        catch (Exception e) { drop(id); throw e; }
    }

    /** Übernimmt eine Datei. Fotos werden verkleinert, Ort und Kameradaten fallen dabei weg. */
    JSONObject add(Uri u) throws Exception { return add(u, false); }

    /** Mit raw bleibt auch ein Foto genau so, wie es ist. */
    JSONObject add(Uri u, boolean raw) throws Exception {
        String mime = c.getContentResolver().getType(u), name = "Datei";
        long size = -1;
        if ("content".equals(u.getScheme())) try (Cursor q = c.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (q != null && q.moveToFirst()) { if (q.getString(0) != null) name = q.getString(0); if (!q.isNull(1)) size = q.getLong(1); }
        } else throw new IOException("Diese Quelle wird nicht unterstützt.");
        if (mime == null) mime = "application/octet-stream";
        if (size > MAX) throw new IOException("Dateien dürfen höchstens 100 MB groß sein.");
        String id = "f" + UUID.randomUUID().toString().replace("-", "");
        File f = file(id);
        String thumb = null;
        try {
            if (!raw && mime.startsWith("image/") && !mime.equals("image/gif") && !mime.contains("svg")) {
                Bitmap b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.getContentResolver(), u), (d, info, s) -> {
                    d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    int w = info.getSize().getWidth(), h = info.getSize().getHeight(), m = Math.max(w, h);
                    if (m > SIDE) d.setTargetSize(Math.max(1, w * SIDE / m), Math.max(1, h * SIDE / m));
                });
                boolean png = b.hasAlpha();
                try (OutputStream o = new FileOutputStream(f)) { b.compress(png ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 86, o); }
                mime = png ? "image/png" : "image/jpeg";
                name = name.replaceFirst("\\.[^.]*$", "") + (png ? ".png" : ".jpg");
                thumb = small(b);
            } else try (InputStream in = c.getContentResolver().openInputStream(u); OutputStream o = new FileOutputStream(f)) {
                if (in == null) throw new IOException("Die Datei lässt sich nicht öffnen.");
                byte[] b = new byte[65536];
                long all = 0;
                int n;
                while ((n = in.read(b)) > 0) {
                    if ((all += n) > MAX) throw new IOException("Dateien dürfen höchstens 100 MB groß sein.");
                    o.write(b, 0, n);
                }
            }
            return note(id, name, mime, thumb);
        } catch (Exception | OutOfMemoryError e) {
            drop(id);
            throw e instanceof IOException x && x.getMessage() != null && x.getMessage().startsWith("D") ? x : new IOException("„" + name + "“ lässt sich nicht lesen.");
        }
    }
}
