package de.hitzler.plauderwerk;

import android.app.Application;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

import org.json.JSONObject;

public class App extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Notif.channels(this);
        initFirebase(this);
    }

    /** Das Firebase-Projekt steht nicht in der App. Home Assistant nennt es nach der Anmeldung. */
    static synchronized boolean initFirebase(Application app) {
        try {
            String saved = new Store(app).get("firebase");
            if (saved == null) return false;
            JSONObject o = new JSONObject(saved);
            FirebaseOptions opt = new FirebaseOptions.Builder()
                    .setProjectId(o.getString("project_id")).setGcmSenderId(o.getString("sender_id"))
                    .setApplicationId(o.getString("app_id")).setApiKey(o.getString("api_key")).build();
            for (FirebaseApp a : FirebaseApp.getApps(app)) {
                if (!FirebaseApp.DEFAULT_APP_NAME.equals(a.getName())) continue;
                if (a.getOptions().equals(opt)) return true;
                a.delete();
            }
            FirebaseApp.initializeApp(app, opt);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
