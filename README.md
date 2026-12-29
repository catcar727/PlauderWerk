# PlauderWerk

Chat für zu Hause über Home Assistant. Die Nachrichten liegen auf dem eigenen Home Assistant.

- `app/` Android-App: Oberfläche in `assets`, dünner Java-Teil für Anmeldung, Dateien, Push und Updates.
- `custom_components/plauderwerk/` Erweiterung „PlauderWerk Push“ für Home Assistant (über HACS installierbar).
- `dashboard/` Zusatz für HA Chat im Browser, als Dashboard-Ressource eingebunden.
- `dev/` Prüfungen gegen einen lokalen Test-Server mit nachgebautem Firebase.

Voraussetzung in Home Assistant ist die Erweiterung [HA Chat](https://github.com/uh-si/ha-chat).

## Ändern und veröffentlichen
Updates laufen nur über Google Play. Der ganze Ablauf steht in [CLAUDE.md](CLAUDE.md).

## Meine Ablage
Ein Chat nur mit sich selbst. Die Erweiterung legt ihn je Person beim ersten Öffnen der App in HA Chat an (`selfchat.py`).

## Chat im Browser offen halten
`dashboard/chat-offen-halten.js` merkt sich je Browser-Tab den geöffneten Chat und die Entwürfe von HA Chat und stellt sie
wieder her, wenn Home Assistant die Seite nach 5 Minuten im Hintergrund neu aufbaut. Die Datei liegt in Home Assistant
als Dashboard-Ressource (Typ Modul, Inhalt direkt in der Adresse). Nach einer Änderung dort neu einspielen.

## Dateien
Abgelegte Dateien liegen in Home Assistant unter `/share/PlauderWerk`: je Person ein Ordner und `Gemeinsam` für alle.
Ein Netzlaufwerk wird in Home Assistant als Netzwerkspeicher (Verwendung „Share“) eingebunden und dann unter
PlauderWerk Push, Konfigurieren, „Speicherort für Dateien“ ausgewählt.

## Push
Home Assistant schickt Firebase nur eine Zufallsnummer und die Nummer des Chats. Den Text holt die App
danach mit der eigenen Anmeldung direkt aus Home Assistant. Schlüssel gehören nie in dieses Repo.
