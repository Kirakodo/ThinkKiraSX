# Geplante Funktionen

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
| ![Startseite](../images/screen-start.png) | ![Nachrichten](../images/screen-messages.png) | ![SOS](../images/screen-sos.png) |

- **USB-Befehle:** `kira help`, `kira info`, `kira reboot`.
