# PlauderWerk

Chat für zu Hause über Home Assistant. Die Nachrichten liegen auf dem eigenen Home Assistant.

- `app/` Android-App: Oberfläche in `assets`, dünner Java-Teil für Anmeldung, Dateien, Push und Updates.
- `custom_components/plauderwerk/` Erweiterung „PlauderWerk Push“ für Home Assistant (über HACS installierbar).
- `dev/` Prüfungen gegen einen lokalen Test-Server mit nachgebautem Firebase.

Voraussetzung in Home Assistant ist die Erweiterung [HA Chat](https://github.com/uh-si/ha-chat).

## Bauen
Version in `version.txt` erhöhen und in `app.js` unter `NEWS` eintragen. Dann `UPLOAD_STORE_FILE` und
`UPLOAD_STORE_PASSWORD` setzen und `gradle :app:bundleRelease` ausführen. Updates laufen nur über Google Play.

## Push
Home Assistant schickt Firebase nur eine Zufallsnummer und die Nummer des Chats. Den Text holt die App
danach mit der eigenen Anmeldung direkt aus Home Assistant. Schlüssel gehören nie in dieses Repo.

## Neue Version veröffentlichen
`version.txt` auf `main` ändern. GitHub baut, signiert und gibt die Version im internen Test frei. Nötige Secrets:
`PLAY_SERVICE_ACCOUNT`, `UPLOAD_KEYSTORE_BASE64`, `UPLOAD_STORE_PASSWORD`. Öffentliche Versionen gehen nie automatisch raus.
