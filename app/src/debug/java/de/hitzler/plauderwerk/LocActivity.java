package de.hitzler.plauderwerk;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;

/** Nur in der Testversion: sucht den Standort ohne Webansicht. Aufruf über adb, siehe dev/device_loc.py. */
public class LocActivity extends Activity {
    private Locator l;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        l = new Locator(this, s -> Log.i("PWTEST", s));
        Log.i("PWTEST", "erlaubt " + Locator.allowed(this));
        l.start();
    }

    @Override
    protected void onStop() { l.finish(); super.onStop(); }
}
