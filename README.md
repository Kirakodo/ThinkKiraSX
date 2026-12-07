# ThinkKiraSX

Eigene Firmware für das **LoRa V4 Kit** (Meshnology, = Heltec WiFi LoRa 32 V4, SX1262 + ESP32-S3).

> **Stand: v0.7.0 (7.12.2026).** LED-Hinweise, Bildschirmschoner mit Uhr, Reichweitentest-Ergebnisse, SOS, Energie sparen, Englisch, Nachrichten und Favoriten, Rollen, Update per WLAN, Designer, Kira-Funk oder Meshtastic.

## Funktionen

Ab 0.2.0 basiert ThinkKiraSX auf dem Code von [ThinkKiraM5](https://github.com/Kirakodo/ThinkKiraM5) (Meshtastic-Fork) und funkt mit den M5-Geräten.

- **Funk:** Kira-Funk (wie beim M5) oder Meshtastic, umschaltbar. Bis 27 dBm, EU-Grenzen werden eingehalten.
- **Nachrichten und Knoten:** wie Meshtastic, Anzeige auf dem OLED.
- **WLAN:** merkt sich Netze, Konfigurator auch per WLAN oder Bluetooth.
- **Webseite:** Loader und Konfigurator auf devsven.de.
- **Rollen:** Handgerät, Repeater/Basis oder Gateway zu Hause, im Konfigurator unter Gerät.
- **SOS:** Startseite → lang → „SOS senden“ (5 s Countdown, ohne Position). Lang drücken beendet.
- **Energie und Sprache:** Einstellungen → lang → „Energie“ (Normal/Sparen) oder „Sprache“ (Deutsch/English).
- **Update per WLAN:** am Gerät Status → lang drücken → „Update suchen“. Mit WLAN prüft es auch selbst alle 12 h.

## Bedienung (Taste PRG)

Kurz = weiter, doppelt = zurück, lang = Menü öffnen / auswählen, 3,5 s halten = aus.
Seiten: Start, Nachrichten, Knoten, Status, Einstellungen (im Designer anpassbar).

## Installieren

> ⚠️ Zuerst die LoRa-Antenne aufschrauben. Nie ohne Antenne einschalten.

1. In Chrome oder Edge **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen, „Installieren / Aktualisieren“ klicken. Von 0.1.x auf 0.2.0 wird das Gerät einmal komplett gelöscht (hakt der Loader selbst an).
3. Wird es nicht gefunden: **PRG** halten, **RST** kurz drücken, noch einmal versuchen.

## Mehr

[Zusammenbau](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/ZUSAMMENBAU.md) · [Hardware](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/HARDWARE.md) · [Geplant](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/PLAN.md) · USB-Befehle: `kira help` (115200 Baud)

Lizenz: GPL-3.0
