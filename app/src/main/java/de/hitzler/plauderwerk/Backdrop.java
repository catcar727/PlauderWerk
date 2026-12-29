package de.hitzler.plauderwerk;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.util.Base64;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.UUID;

/** Eigene Hintergrundbilder. Sie bleiben auf dem Handy. */
final class Backdrop {
    private static final int SIDE = 2048;
    private final Context c;
    private final File dir;

    Backdrop(Context ctx) { c = ctx.getApplicationContext(); dir = new File(c.getFilesDir(), "hintergrund"); dir.mkdirs(); }

    private File file(String id) { return new File(dir, "b" + id.replaceAll("[^a-z0-9]", "")); }

    void drop(String id) { file(id).delete(); }

    void clear() { File[] l = dir.listFiles(); if (l != null) for (File f : l) f.delete(); }

    /** Verkleinert das Foto und legt es ohne Ort und Kameradaten ab. */
    String add(Uri u) throws IOException {
        if (!"content".equals(u.getScheme()) || (c.getPackageName() + ".dateien").equals(u.getAuthority())) throw new IOException("Diese Quelle wird nicht unterstützt.");
        String id = UUID.randomUUID().toString().replace("-", "");
        try {
            Bitmap b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.getContentResolver(), u), (d, info, s) -> {
                d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int w = info.getSize().getWidth(), h = info.getSize().getHeight(), m = Math.max(w, h);
                if (m > SIDE) d.setTargetSize(Math.max(1, w * SIDE / m), Math.max(1, h * SIDE / m));
            });
            try (OutputStream o = new FileOutputStream(file(id))) { if (!b.compress(Bitmap.CompressFormat.JPEG, 84, o)) throw new IOException(); }
            return id;
        } catch (Exception | OutOfMemoryError e) {
            drop(id);
            throw new IOException("Das Bild lässt sich nicht lesen.");
        }
    }

    String data(String id) {
        try { return "data:image/jpeg;base64," + Base64.encodeToString(Files.readAllBytes(file(id).toPath()), Base64.NO_WRAP); }
        catch (Exception | OutOfMemoryError e) { return ""; }
    }
}
