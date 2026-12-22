# ThinkKiraSX

Eigene Firmware für das **LoRa V4 Kit** (Meshnology, = Heltec WiFi LoRa 32 V4, SX1262 + ESP32-S3, OLED 128×64).

> **Stand: v0.8.8 (22.12.2026).** Neu: Name und alle anderen Eingaben im Konfigurator bleiben gespeichert (vorher kam manchmal der alte Wert zurück), zu lange Texte werden schon beim Tippen begrenzt. 0.8.7: Werte in der Einstellungs-Liste passen jetzt zu den Seiten (Knoten ohne das eigene Gerät, Akku, Module, Nachrichten). 0.8.6: Im ThinkKira-Programm sind die Einstellungen jetzt eine Liste mit Suche, Gruppen, aktuellen Werten und Schaltern. 0.8.5: Im ThinkKira-Programm mit mehreren verbundenen Geräten „Für alle übernehmen“ (Einstellungen, Kanäle, Design an mehrere Geräte). 0.8.4: „Gerät suchen“ (Hinweis + Blinken, aus dem ThinkKira-Programm), Werkzeuge im Programm im App-Stil. Im ThinkKira-Programm verbinden sich Konfigurator und Designer von selbst. Funkt mit den ThinkKira-M5-Geräten (Kira-Funk) oder im Meshtastic-Netz. Eigene OLED-Oberfläche, Rollen, SOS, Update per WLAN, eigenes WLAN als Access Point oder Expander. Neu: Update ohne Internet am Gerät über das ThinkKira-Programm.

Basiert auf [ThinkKiraM5](https://github.com/Kirakodo/ThinkKiraM5) (Meshtastic-Fork), angepasst an das V4-Board. Ohne GPS.

## Funktionen

- **Funk:** Kira-Funk (wie beim M5) oder Meshtastic, umschaltbar. Bis 27 dBm, EU-Grenzen werden eingehalten.
- **Rollen:** Handgerät, Repeater/Basis (z. B. Solar) oder Gateway zu Hause (WLAN). Im Konfigurator oder am Gerät.
- **Nachrichten:** lesen in voller Länge, Schnellantworten an alle oder an einen Knoten, private Nachrichten markiert.
- **Knoten:** Liste mit Signal und Alter, Favoriten bleiben beim Neustart.
- **SOS:** 5 s Countdown, dann alle 30 s ins Funknetz (ohne Position), optional an Webhooks. Fremdes SOS wird groß angezeigt.
- **Anzeige:** Seiten Start, Nachrichten, Knoten, Status, Einstellungen. Statuszeile mit Uhrzeit, Akku, WLAN, Funk. Bildschirmschoner mit Uhr. Deutsch oder Englisch.
- **Energie:** Normal oder Sparen (Schlafmodus, Funk und Taste wecken). Hinweis bei schwachem Akku, LED-Hinweise.
- **WLAN-Modus:** Normal (verbindet sich mit deinem WLAN), **Access Point** (eigenes WLAN ohne Router, Konfigurator dann unter https://192.168.4.1) oder **Expander** (gibt das Internet deines WLANs über ein eigenes WLAN weiter, z. B. im Garten, gemächliches Tempo). Name und Passwort im Konfigurator (Vorgabe „ThinkKira-xxxx“ / „thinkkira“, bitte ändern). Am Gerät: Einstellungen → WLAN-Modus.
- **Update per WLAN:** am Gerät „Update suchen“. Mit WLAN prüft es auch selbst alle 12 h. Schlägt es fehl, läuft die alte Version weiter.
- **Webseite (devsven.de):** Loader, Konfigurator (USB, Bluetooth, WLAN) und Designer.

## Bedienung (Taste PRG)

| Drücken | Wirkung |
|---|---|
| kurz | nächste Seite / nächster Eintrag |
| doppelt | vorherige Seite / Menü zurück |
| lang (0,6 s) | Menü öffnen / auswählen |
| 3,5 s halten | ausschalten (PRG drücken = wieder an) |

Die Taste RST startet das Gerät neu. Seiten, Startseite, Statuszeile und Schnellantworten stellst du im Designer ein (ohne Gerät oder per USB/Bluetooth).

## Installieren

> ⚠️ Zuerst die LoRa-Antenne aufschrauben. Nie ohne Antenne einschalten.

1. In Chrome oder Edge **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen, „Installieren / Aktualisieren“ klicken. Von 0.1.x wird das Gerät einmal komplett gelöscht (hakt der Loader selbst an).
3. Wird es nicht gefunden: **PRG** halten, **RST** kurz drücken, noch einmal versuchen.

Danach kommen Updates per WLAN (Einstellungen → lang → „Update suchen“) oder wieder über den Loader.

## Mehr

[Zusammenbau](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/ZUSAMMENBAU.md) · [Hardware](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/HARDWARE.md) · [Stand und Plan](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/PLAN.md) · USB-Befehle: `kira help` (115200 Baud)

Lizenz: GPL-3.0
