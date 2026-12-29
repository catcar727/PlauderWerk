# PlauderWerk

Chat für zu Hause über Home Assistant. Die Nachrichten liegen auf dem eigenen Home Assistant.

- `app/` Android-App: Oberfläche in `assets`, dünner Java-Teil für Anmeldung, Dateien, Push und Updates.
- `custom_components/plauderwerk/` Erweiterung „PlauderWerk Push“ für Home Assistant (über HACS installierbar).
- `dev/` Prüfungen gegen einen lokalen Test-Server mit nachgebautem Firebase.

Voraussetzung in Home Assistant ist die Erweiterung [HA Chat](https://github.com/uh-si/ha-chat).

## Ändern und veröffentlichen
Updates laufen nur über Google Play. Der ganze Ablauf steht in [CLAUDE.md](CLAUDE.md).

## Meine Ablage
Ein Chat nur mit sich selbst. Die Erweiterung legt ihn je Person beim ersten Öffnen der App in HA Chat an (`selfchat.py`).

## Dateien
Abgelegte Dateien liegen in Home Assistant unter `/share/PlauderWerk`: je Person ein Ordner und `Gemeinsam` für alle.
Ein Netzlaufwerk wird in Home Assistant als Netzwerkspeicher (Verwendung „Share“) eingebunden und dann unter
PlauderWerk Push, Konfigurieren, „Speicherort für Dateien“ ausgewählt.

## Chat im eigenen Fenster
`dashboard/chat-fenster.js` löst HA Chat am PC aus der Webseite: Der Knopf neben der Suche öffnet den Chat in einem eigenen
Fenster ohne Seitenleiste und Kopfzeile. Über das Browsermenü lässt sich dieselbe Ansicht als App „PlauderWerk“ installieren.
Eingebunden als Dashboard-Ressource (JavaScript-Modul), HA Chat selbst bleibt unverändert.

## Push
Home Assistant schickt Firebase nur eine Zufallsnummer und die Nummer des Chats. Den Text holt die App
danach mit der eigenen Anmeldung direkt aus Home Assistant. Schlüssel gehören nie in dieses Repo.
