# ThinkKiraSX

Eigene Firmware für das **ESP32 LoRa V4 Kit** (Meshnology) = **Heltec WiFi LoRa 32 V4** mit SX1262 und ESP32-S3.

> **Stand: v0.1.0 (6.12.2026, erste Testversion).** Erste Firmware: Kira-Funk (Nachrichten, Knoten), OLED-Oberfläche, Bedienung mit PRG, Akku, USB-Befehle.

Versionen: `0.<Phase>.<Fix>`. 1.0.0 kommt, wenn alles stabil ist.

## Hardware

![Skizze Heltec WiFi LoRa 32 V4](images/board.png)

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
- **Webseite:** Loader (installieren, ältere Versionen), Designer (Bildschirm gestalten), Konfigurator per USB, Bluetooth oder WLAN.
So könnte die Anzeige aussehen (Entwürfe):

| Startseite | Nachrichten | SOS |
|---|---|---|
| ![Startseite](images/screen-start.png) | ![Nachrichten](images/screen-messages.png) | ![SOS](images/screen-sos.png) |

- **USB-Befehle:** `kira help`, `kira info`, `kira reboot`.

## Stand der Firmware

| Bereich | Stand |
|---|---|
| Build über GitHub Actions (inkl. `factory.bin`) | fertig |
| Release-Ablauf (Tag `v*` → Release mit Firmware + `manifest.json`) | fertig |
| Loader auf devsven.de (Installieren, ältere Versionen, `firmware.php` mit Token fürs private Repo) | fertig |
| Front-End V4.2/V4.3 erkennen und schalten, Sendeleistung umrechnen | 0.1.0 |
| Kira-Funk: 869,525 MHz, SF11, BW 250 kHz, max. 27 dBm, Duty Cycle 10 %/h | 0.1.0 |
| Nachrichten an alle, Schnellantworten, Weiterleiten über bis zu 3 Geräte | 0.1.0 |
| Knotenliste (Name, RSSI, Akku), Bake alle 15 min | 0.1.0 |
| Anzeige: Start, Nachrichten, Knoten, Status; Bildschirm aus nach Zeit | 0.1.0 |
| Taste PRG: kurz = weiter, lang = Aktion, 3,5 s halten = aus | 0.1.0 |
| Akku in Volt und Prozent | 0.1.0 |
| USB-Befehle (`kira help`, `info`, `send`, `nodes`, `msgs`, `name`, `power`, `screen`, `reboot`, `off`) | 0.1.0 |
| Designer auf devsven.de: Seiten (Reihenfolge, an/aus), Startseite, Statuszeile, Schnellantworten, Vorschau, per USB aufs Gerät (`kira design`) | in main (kommt mit dem nächsten Release) |
| Verschlüsselung, Direktnachrichten, WLAN, Update per WLAN, Bluetooth, GNSS, SOS, Energieprofile, Meshtastic | geplant |

### Bedienung (0.1.0)

| Seite | kurz drücken | lang drücken (0,6–1,5 s) |
|---|---|---|
| Start | nächste Seite | Ping (Bake) senden |
| Nachrichten | nächste Seite | Schnellantwort wählen; dann kurz = nächste, lang = senden |
| Knoten | weiterblättern / nächste Seite | – |
| Status | nächste Seite | Ping senden |

**3,5 s halten** = ausschalten. **PRG drücken** = wieder an. Ist der Bildschirm aus, weckt der erste Druck nur.

USB-Befehle: seriellen Monitor mit 115200 Baud öffnen, `kira help` eingeben.

## Zusammenbau

Das Kit kommt in Einzelteilen. Das Board sitzt schon im schwarzen Rahmen, das Antennenkabel ist schon an der SMA-Buchse.
Meshnology legt keine Anleitung bei. Die Schritte unten passen zu den Teilen im Kit (Stand Dezember 2026).

**Im Kit:**

![Teile des Kits, nummeriert](images/kit-teile.png)

| Nr. | Teil | Wofür |
|---|---|---|
| 1 | Schwarzer Rahmen mit Board und SMA-Buchse | Vorderteil, Display und Tasten |
| 2 | Grüne Schale | Rückseite, nimmt den Akku auf |
| 3 | Schwarze Trennplatte mit Rillen | kommt zwischen Akku und Board |
| 4 | Akku 3,7 V, 3000 mAh, mit Stecker | Stromversorgung |
| 5 | 3 Schrauben | Gehäuse verschrauben |
| 6 | 3 Ringe | Unterlegring für die Antenne |
| 7 | Schraubendreher | Werkzeug |
| 8 | Antenne 868 MHz (SMA) | LoRa-Funk |
| 9 | Kabel, kleine Antenne (Heltec-Box), Stiftleisten | **nicht nötig** (Reserve, Stiftleisten nur zum Löten) |

> ⚠️ **Nie ohne LoRa-Antenne einschalten.** Senden ohne Antenne kann den Funkteil (bis 28 dBm) sofort zerstören.
> Deshalb die Antenne **zuerst** aufschrauben und erst dann den Akku einstecken oder USB anschließen.

![Aufbau von vorne nach hinten](images/zusammenbau-aufbau.png)

![Schritt 1: Antenne zuerst](images/zusammenbau-antenne.png)

1. **Antenne aufschrauben:** Einen Ring (6) auf die SMA-Buchse am Rahmen legen, dann die Antenne (8) aufschrauben,
   nur handfest. Die übrigen Ringe sind Ersatz.
2. **Kabel prüfen:** Das dünne Antennenkabel innen muss fest auf dem kleinen Stecker am Board sitzen und darf
   nicht geknickt sein. Nicht daran ziehen.

   ![Schritt 3: Akku anstecken](images/zusammenbau-akku.png)

3. **Akku anstecken:** Akkustecker in die 2-polige Akku-Buchse auf der Rückseite des Boards stecken
   (kleine weiße Buchse). Vorher prüfen: rotes Kabel = Plus, passend zur Markierung am Board.
   Im Zweifel nicht einstecken. Das Display kann jetzt kurz angehen, das ist normal.
4. **Trennplatte auflegen:** Die schwarze Trennplatte (3) auf die Rückseite des Boards legen.
   Das Akkukabel seitlich vorbeiführen, nicht einklemmen.
5. **Akku auflegen:** Akku (4) auf die Trennplatte legen.
6. **Zusammensetzen:** Grüne Schale (2) aufsetzen und andrücken, bis alles bündig sitzt.
   Kein Kabel darf dazwischen hängen.
7. **Verschrauben:** Die 3 Schrauben (5) von der grünen Seite eindrehen. Nur leicht anziehen (Kunststoff).
8. **Test:** USB-C anstecken. Das Display oder die LED geht an, der Akku lädt über USB.

Tasten: **PRG** halten + **RST** kurz drücken = Download-Modus (siehe „Installieren“).

## Installieren

![Weg der Firmware: GitHub Release → devsven.de → Gerät, Updates per WLAN](images/update-weg.png)

1. In Chrome oder Edge am PC **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen.
3. „Installieren / Aktualisieren“ klicken, Port wählen, warten bis „Fertig!“.

Findet der Browser das Gerät nicht: **PRG** gedrückt halten, **RST** kurz drücken, PRG loslassen, dann noch einmal versuchen.

Dateien direkt: [neuestes Release](https://github.com/Kirakodo/ThinkKiraSX/releases/latest) – `thinkkira-sx.factory.bin` (komplett, Adresse 0x0), `thinkkira-sx.bin` (nur Update).

## Bauen

Kompiliert wird über GitHub Actions (Workflow „ThinkKira Build“) bei jedem Push auf `main`. Die Firmware liegt dann als Artefakt am Lauf.

## Lizenz

GPL-3.0. Die Grafiken in `images/` sind selbst erstellt.
