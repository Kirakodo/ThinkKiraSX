# ThinkKiraSX

Eigene Firmware für das **ESP32 LoRa V4 Kit** (Meshnology) = **Heltec WiFi LoRa 32 V4** mit SX1262 und ESP32-S3.

> **Stand: v0.1.0 (in Entwicklung).** Grundgerüst: Build und Release über GitHub, Web-Flasher-Anbindung an devsven.de. Noch keine Firmware-Funktionen.

Versionen: `0.<Phase>.<Fix>`. 1.0.0 kommt, wenn alles stabil ist.

## Hardware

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

## Stand der Firmware

| Bereich | Stand |
|---|---|
| Build über GitHub Actions | fertig (baut, sobald Firmware-Code im Repo ist) |
| Release-Ablauf (Tag `v*` → Release mit Firmware + `manifest.json`) | fertig |
| Web-Flasher über devsven.de (`firmware.php`) | vorbereitet |
| Funk (SX1262 + Front-End) | geplant |
| Anzeige, Taste, Akku | geplant |
| Eigene Funktionen | geplant |

## Installieren

Noch kein Release. Sobald es eins gibt:

1. In Chrome oder Edge am PC **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen.
3. „Installieren / Aktualisieren“ klicken, Port wählen, warten bis „Fertig!“.

Findet der Browser das Gerät nicht: **PRG** gedrückt halten, **RST** kurz drücken, PRG loslassen, dann noch einmal versuchen.

Dateien direkt: [neuestes Release](https://github.com/Kirakodo/ThinkKiraSX/releases/latest) – `thinkkira-sx.factory.bin` (komplett, Adresse 0x0), `thinkkira-sx.bin` (nur Update).

## Bauen

Kompiliert wird über GitHub Actions (Workflow „ThinkKira Build“) bei jedem Push auf `main`. Die Firmware liegt dann als Artefakt am Lauf.

## Lizenz

GPL-3.0.
