# ThinkKiraSX

Eigene Firmware für das **LoRa V4 Kit** (Meshnology, = Heltec WiFi LoRa 32 V4, SX1262 + ESP32-S3).

> **Stand: v0.1.2 (6.12.2026).** Kira-Funk (Nachrichten, Knoten), OLED-Oberfläche, Bedienung mit PRG, Akku, USB-Befehle, Designer, Konfigurator.

## Funktionen

- **Funk:** eigenes Netz (Kira-Funk), 869,525 MHz, bis 27 dBm, EU-Grenzen werden eingehalten.
- **Nachrichten:** an alle senden und empfangen, Schnellantworten, Weiterleiten über andere Geräte.
- **Knoten:** Liste mit Name, Signal und Akku der anderen Geräte.
- **Anzeige:** Start, Nachrichten, Knoten, Status. Im **Designer** anpassbar.
- **Akku:** Spannung und Prozent.
- **Webseite:** Loader, Konfigurator (per USB) und Designer auf devsven.de.

## Bedienung (Taste PRG)

| Drücken | Wirkung |
|---|---|
| kurz | nächste Seite |
| lang (ca. 1 s) | Start/Status: Ping senden · Nachrichten: Schnellantwort wählen und senden |
| 3,5 s halten | ausschalten (PRG drücken = an) |

## Installieren

> ⚠️ Zuerst die LoRa-Antenne aufschrauben. Nie ohne Antenne einschalten.

1. In Chrome oder Edge **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen, „Installieren / Aktualisieren“ klicken.
3. Wird es nicht gefunden: **PRG** halten, **RST** kurz drücken, noch einmal versuchen.

## Mehr

[Zusammenbau](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/ZUSAMMENBAU.md) · [Hardware](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/HARDWARE.md) · [Geplant](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/PLAN.md) · USB-Befehle: `kira help` (115200 Baud)

Lizenz: GPL-3.0
