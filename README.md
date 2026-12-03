# ThinkKiraSX

Eigene Firmware für das **ESP32 LoRa V4 Kit** (Meshnology) = **Heltec WiFi LoRa 32 V4** mit SX1262 und ESP32-S3.

> **Stand: v0.1.0 (in Entwicklung).** Grundgerüst: Build und Release über GitHub, Web-Flasher-Anbindung an devsven.de. Noch keine Firmware-Funktionen.

Versionen: `0.<Phase>.<Fix>`. 1.0.0 kommt, wenn alles stabil ist.

## Hardware

![Skizze Heltec WiFi LoRa 32 V4](https://raw.githubusercontent.com/Kirakodo/ThinkKiraSX/main/images/board.png)

| Teil | Wert |
|---|---|
| MCU | ESP32-S3R2, 240 MHz, WLAN, Bluetooth 5 |
| Speicher | 16 MB Flash, 2 MB PSRAM |
| Funk | SX1262 + Front-End (bis 28 dBm), 863–928 MHz |
| Anzeige | OLED 0,96″ 128×64 (SSD1315) |
| USB | USB-C, nativer ESP32-S3-USB |
| Strom | Li-Ion-Akku 3000 mAh (im Kit), Solar 4,7–6 V |
| Erweiterung | GNSS-Port (Modul nicht im Kit), zweiter I²C |

Es gibt zwei Board-Revisionen (V4.2 mit GC1109, V4.3 mit KCT8103L). Die Firmware soll beide beim Start erkennen.
Nicht für die Variante **V4-R8** geeignet (andere Pins).

## Funktionen (geplant)

Vorbild ist [ThinkKiraM5](https://github.com/Kirakodo/ThinkKiraM5), angepasst an das V4-Board. Noch ist nichts davon umgesetzt.

- **Funk:** Kira-Funk (eigenes Netz) oder Meshtastic-kompatibel, umschaltbar. Front-End wird automatisch erkannt (V4.2/V4.3), Sendeleistung bis 28 dBm, EU868-Grenzen (Leistung, Duty Cycle) werden eingehalten.
- **Nachrichten:** senden und empfangen, Schnellantworten, Knotenliste mit Favoriten.
- **Anzeige:** eigene Oberfläche für das OLED 128×64 mit Seiten (Start, Nachrichten, Knoten, Status, Einstellungen), Statuszeile (Akku, Funk, WLAN, Uhrzeit), Bildschirm aus nach Zeit. Deutsch oder Englisch.
- **Bedienung mit einer Taste (PRG):** kurz = nächste Seite, lang = Menü/auswählen, sehr lang = SOS oder Ausschalten.
- **Akku:** Spannung und Prozent auf dem Bildschirm, Laden über USB oder Solar, Energieprofile wie beim M5 (Automatik, Wandern, Basis, Nur Nachrichten, Maximal sparen), Deep Sleep mit Wecken durch Funk.
- **Position (nur mit GNSS-Modul am GNSS-Port):** eigene Position senden, Navigation zu Wegpunkten und Knoten, Tracks.
- **SOS:** ins Funknetz und an eigene Webhooks, Live-Standort geht automatisch an.
- **Live-Standort:** sendet die Position per WLAN an die Live-Seite. Nach jedem Neustart aus.
- **WLAN:** merkt sich mehrere Netze und verbindet sich automatisch.
- **Update per WLAN:** Gerät prüft selbst auf neue Releases und aktualisiert sich. Schlägt ein Update fehl, läuft die alte Version weiter.
- **Webseite:** Loader (installieren, ältere Versionen), Konfigurator per USB, Bluetooth oder WLAN.
So könnte die Anzeige aussehen (Entwürfe):

| Startseite | Nachrichten | SOS |
|---|---|---|
| ![Startseite](https://raw.githubusercontent.com/Kirakodo/ThinkKiraSX/main/images/screen-start.png) | ![Nachrichten](https://raw.githubusercontent.com/Kirakodo/ThinkKiraSX/main/images/screen-messages.png) | ![SOS](https://raw.githubusercontent.com/Kirakodo/ThinkKiraSX/main/images/screen-sos.png) |

- **USB-Befehle:** `kira help`, `kira info`, `kira reboot`.

## Stand der Firmware

| Bereich | Stand |
|---|---|
| Build über GitHub Actions | fertig (baut, sobald Firmware-Code im Repo ist) |
| Release-Ablauf (Tag `v*` → Release mit Firmware + `manifest.json`) | fertig |
| Web-Flasher über devsven.de (`firmware.php`) | vorbereitet |
| Alle Funktionen oben | geplant |

## Installieren

![Weg der Firmware: GitHub Release → devsven.de → Gerät, Updates per WLAN](https://raw.githubusercontent.com/Kirakodo/ThinkKiraSX/main/images/update-weg.png)

Noch kein Release. Sobald es eins gibt:

1. In Chrome oder Edge am PC **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen.
3. „Installieren / Aktualisieren“ klicken, Port wählen, warten bis „Fertig!“.

Findet der Browser das Gerät nicht: **PRG** gedrückt halten, **RST** kurz drücken, PRG loslassen, dann noch einmal versuchen.

Dateien direkt: [neuestes Release](https://github.com/Kirakodo/ThinkKiraSX/releases/latest) – `thinkkira-sx.factory.bin` (komplett, Adresse 0x0), `thinkkira-sx.bin` (nur Update).

## Bauen

Kompiliert wird über GitHub Actions (Workflow „ThinkKira Build“) bei jedem Push auf `main`. Die Firmware liegt dann als Artefakt am Lauf.

## Lizenz

GPL-3.0. Die Grafiken in `images/` sind selbst erstellt.
