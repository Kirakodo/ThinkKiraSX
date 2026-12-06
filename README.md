# ThinkKiraSX

Eigene Firmware für das **LoRa V4 Kit** (Meshnology, = Heltec WiFi LoRa 32 V4, SX1262 + ESP32-S3).

> **Stand: v0.2.3 (6.12.2026).** Bedienung wie beim M5 mit der Taste PRG (kurz weiter, doppelt zurück, lang Menü), Menüs je Seite, Designer, Kira-Funk oder Meshtastic, Konfigurator vom M5. Ohne GPS, Sensoren und Buzzer.

## Funktionen

Ab 0.2.0 basiert ThinkKiraSX auf dem Code von [ThinkKiraM5](https://github.com/Kirakodo/ThinkKiraM5) (Meshtastic-Fork) und funkt mit den M5-Geräten.

- **Funk:** Kira-Funk (wie beim M5) oder Meshtastic, umschaltbar. Bis 27 dBm, EU-Grenzen werden eingehalten.
- **Nachrichten und Knoten:** wie Meshtastic, Anzeige auf dem OLED.
- **WLAN:** merkt sich Netze, Konfigurator auch per WLAN oder Bluetooth.
- **Webseite:** Loader und Konfigurator auf devsven.de.
- **Geplant:** Rollen Repeater / Gateway / Handgerät, Update per WLAN.

## Bedienung (Taste PRG)

Kurz = weiter, doppelt = zurück, lang = Menü öffnen / auswählen, 3,5 s halten = aus.
Seiten: Start, Nachrichten, Knoten, Status (im Designer anpassbar).

## Installieren

> ⚠️ Zuerst die LoRa-Antenne aufschrauben. Nie ohne Antenne einschalten.

1. In Chrome oder Edge **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen, „Installieren / Aktualisieren“ klicken. Von 0.1.x auf 0.2.0 wird das Gerät einmal komplett gelöscht (hakt der Loader selbst an).
3. Wird es nicht gefunden: **PRG** halten, **RST** kurz drücken, noch einmal versuchen.

## Mehr

[Zusammenbau](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/ZUSAMMENBAU.md) · [Hardware](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/HARDWARE.md) · [Geplant](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/PLAN.md) · USB-Befehle: `kira help` (115200 Baud)

Lizenz: GPL-3.0
