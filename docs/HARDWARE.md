# Hardware

![Skizze Heltec WiFi LoRa 32 V4](../images/board.png)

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

Pins und Details: `src/pins.h`.
