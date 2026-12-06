// Pinbelegung Heltec WiFi LoRa 32 V4 (LoRa V4 Kit). Quelle: hardware/LoRa-V4-Kit-Hardware.md
#pragma once

// SX1262 (eigener SPI-Bus)
#define PIN_LORA_NSS   8
#define PIN_LORA_SCK   9
#define PIN_LORA_MOSI  10
#define PIN_LORA_MISO  11
#define PIN_LORA_RST   12
#define PIN_LORA_BUSY  13
#define PIN_LORA_DIO1  14
#define LORA_TCXO_VOLT 1.8f

// Front-End (PA/LNA)
#define PIN_FEM_POWER  7   // LDO für FEM, HIGH = an (beide Revisionen)
#define PIN_FEM_CSD    2   // Chip-Enable, HIGH = an; beim Start Erkennung V4.2/V4.3
#define PIN_FEM_CPS    46  // nur V4.2 (GC1109): HIGH = volle PA beim Senden
#define PIN_FEM_CTX    5   // nur V4.3 (KCT8103L): HIGH = Senden/LNA-Bypass, LOW = LNA an

// Anzeige SSD1315 (SSD1306-kompatibel)
#define PIN_OLED_SDA   17
#define PIN_OLED_SCL   18
#define PIN_OLED_RST   21
#define OLED_ADDR      0x3C

// Sonstiges
#define PIN_VEXT       36  // LOW = Strom für OLED/GNSS an
#define PIN_LED        35  // HIGH = an
#define PIN_BUTTON     0   // PRG, aktiv LOW
#define PIN_BAT_ADC    1
#define PIN_BAT_CTRL   37  // HIGH = Spannungsteiler an
#define BAT_FACTOR     (4.9f * 1.045f)
