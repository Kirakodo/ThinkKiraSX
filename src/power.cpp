#include "power.h"
#include <Arduino.h>
#include <driver/rtc_io.h>
#include "net.h"
#include "pins.h"

namespace power {
static float v = 0;
static int8_t pct = -1;
static uint32_t last = 0;

static void measure() {
  digitalWrite(PIN_BAT_CTRL, HIGH);
  delay(5);
  uint32_t mv = 0;
  for (int i = 0; i < 8; i++) mv += analogReadMilliVolts(PIN_BAT_ADC);
  digitalWrite(PIN_BAT_CTRL, LOW);
  v = (mv / 8.0f) * BAT_FACTOR / 1000.0f;
  if (v < 2.5f) {
    pct = -1;
    return;
  }
  // grobe Li-Ion-Kennlinie
  static const float VT[] = {3.30f, 3.50f, 3.60f, 3.70f, 3.75f, 3.80f, 3.85f, 3.95f, 4.05f, 4.15f};
  static const int8_t PT[] = {0, 5, 10, 25, 35, 45, 55, 70, 85, 100};
  if (v <= VT[0]) pct = 0;
  else if (v >= VT[9]) pct = 100;
  else
    for (int i = 1; i < 10; i++)
      if (v < VT[i]) {
        pct = PT[i - 1] + (int8_t)((v - VT[i - 1]) / (VT[i] - VT[i - 1]) * (PT[i] - PT[i - 1]));
        break;
      }
  net::setBatteryPercent(pct);
}

void begin() {
  pinMode(PIN_BAT_CTRL, OUTPUT);
  digitalWrite(PIN_BAT_CTRL, LOW);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_BAT_ADC, ADC_2_5db);
  measure();
  last = millis();
}

void update() {
  if (millis() - last >= 30000) {
    last = millis();
    measure();
  }
}

float volts() { return v; }
int8_t percent() { return pct; }

void shutdown() {
  net::sleep();
  digitalWrite(PIN_LED, LOW);
  digitalWrite(PIN_BAT_CTRL, LOW);
  digitalWrite(PIN_VEXT, HIGH);  // OLED aus
  while (digitalRead(PIN_BUTTON) == LOW) delay(10);  // erst loslassen
  delay(100);
  rtc_gpio_pullup_en((gpio_num_t)PIN_BUTTON);
  esp_sleep_enable_ext0_wakeup((gpio_num_t)PIN_BUTTON, 0);
  esp_deep_sleep_start();
}
}  // namespace power
