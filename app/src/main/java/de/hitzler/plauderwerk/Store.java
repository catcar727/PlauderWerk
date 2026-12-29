package de.hitzler.plauderwerk;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Zugang und Geräte-Anmeldung, verschlüsselt mit einem Schlüssel aus dem Android-Keystore. */
final class Store {
    private static final String KEY = "plauderwerk";
    private final SharedPreferences p;

    Store(Context c) { p = c.getSharedPreferences("zugang", Context.MODE_PRIVATE); }

    private static synchronized SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.getKey(KEY, null) instanceof SecretKey k) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return g.generateKey();
    }

    String get(String name) {
        String v = p.getString(name, null);
        if (v == null) return null;
        try {
            byte[] b = Base64.decode(v, Base64.NO_WRAP);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, b, 0, 12));
            return new String(c.doFinal(b, 12, b.length - 12), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    boolean put(String name, String value) {
        if (value == null) return p.edit().remove(name).commit();
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = c.getIV(), d = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] all = new byte[iv.length + d.length];
            System.arraycopy(iv, 0, all, 0, iv.length);
            System.arraycopy(d, 0, all, iv.length, d.length);
            return p.edit().putString(name, Base64.encodeToString(all, Base64.NO_WRAP)).commit();
        } catch (Exception e) {
            return false;
        }
    }

    void clear() { p.edit().clear().commit(); }
}
