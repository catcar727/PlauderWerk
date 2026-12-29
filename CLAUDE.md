# PlauderWerk: So laufen Änderungen

Diese Datei gilt für jede Änderung an der App und geht allgemeinen Vorlagen für Apps vor.

## Grundsatz
- Updates kommen **nur über den Google Play Store**.
- GitHub ist nur für Code und Bau da. Kein eigener Update-Kanal: keine `latest.json`, kein Ordner `apk/`,
  keine GitHub-Releases mit APK, keine APK zum Herunterladen oder Verschicken.
- Dieses Repo, das Firebase-Projekt und die App in der Play Console gibt es schon. Nichts davon neu anlegen.
- Paketname `de.hitzler.plauderwerk` und Upload-Schlüssel bleiben immer gleich.

## Neue Version veröffentlichen
1. Änderung einbauen und prüfen (siehe unten).
2. In `app/src/main/assets/app.js` oben in `NEWS` einen Eintrag mit der neuen Version ergänzen. Der Text `p` wird
   auch der Versionshinweis im Play Store (höchstens 500 Zeichen, einfache Anführungszeichen vermeiden).
3. `version.txt` erhöhen, zum Beispiel von `1.2` auf `1.3`. Der versionCode ist Hauptzahl × 1000 + Nebenzahl und
   muss immer steigen.
4. Alles zusammen auf `main` pushen. Die Änderung an `version.txt` startet `.github/workflows/play.yml`:
   bauen, signieren, hochladen und im **internen Test** freigeben.
5. Den Lauf unter „Actions“ prüfen. Erst wenn im Protokoll „ist im internen Test freigegeben“ steht, ist die Version
   draußen. Bei „muss aber in der Play Console noch freigegeben werden“ fehlt dort noch die Freigabe.

Der interne Test braucht keine Rückfrage. Eine öffentliche Version nur nach ausdrücklichem Ja von Chris.
Änderungen ohne neue `version.txt` landen nur im Repo und lösen kein Update aus.

## Prüfen
- `python3 dev/test_play_upload.py`: Upload-Skript gegen ein nachgebautes Google Play.
- `dev/run_ha.sh`, `dev/setup_ha.py`, `dev/serve.py`: lokaler Test-Server mit Testbenutzern und Oberfläche im Browser.
- `node dev/ui.test.js`: zwei Personen chatten. `dev/test_bridge.py` und `dev/test_browser.py`: Push aufs Handy und in den Browser. `node dev/loeschen.test.js`: Chats und Gruppen löschen. `node dev/ruhezeit.test.js`: Ruhezeit. `node dev/hintergrund.test.js`: Hintergründe (braucht nur `dev/serve.py`). `node dev/aufnahme.test.js`: Sprachnachrichten und Videos. `node dev/umfrage.test.js`: Umfragen, Standort und langer Druck auf Senden. `node dev/breite.test.js`: nichts ist breiter als der Bildschirm.
- `dev/test_selfchat.py` und `node dev/ablage.test.js`: Meine Ablage, im Server und in der App.
- `dev/test_files.py` und `node dev/dateien.test.js`: Dateibereich, im Server und in der App.
- `node dev/fenster.test.js`: HA Chat im eigenen Fenster (`dashboard/chat-fenster.js`), nach jedem Update von HA Chat oder Home Assistant prüfen.
- `dev/test_bridge.py`: Push-Erweiterung. `dev/device_push.py`: Meldungen im Android-Emulator. `dev/device_loc.py`: Standortsuche im Emulator.

## Push-Erweiterung für Home Assistant
`custom_components/plauderwerk/` kommt über HACS aus diesem Repo, nicht über den Play Store. Bei Änderungen dort die
Version in `manifest.json` erhöhen.

## Geheimes
Das Repo ist öffentlich. Schlüssel, Passwörter, `google-services.json`, private Adressen und E-Mail-Adressen gehören nie
hinein, auch nicht in Tests oder Commit-Texte. Die Zugänge liegen als GitHub-Secrets: `PLAY_SERVICE_ACCOUNT`,
`UPLOAD_KEYSTORE_BASE64`, `UPLOAD_STORE_PASSWORD`.
