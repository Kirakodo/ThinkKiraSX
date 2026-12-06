#include "fem.h"
#include <Arduino.h>
#include "pins.h"

namespace fem {
static Type t = KCT8103L;

// Gewinn des FEM in dB je SX1262-Leistung 0…21 dBm (Werte wie Meshtastic)
static const uint8_t GAIN_GC1109[22]  = {11,11,11,11,11,11,11,11,11,11,11,11,11,11,11,11,10,10,9,9,8,7};
static const uint8_t GAIN_KCT8103L[22] = {13,13,13,13,13,13,13,13,13,13,13,13,13,13,12,12,11,11,10,9,8,7};

void detect() {
  pinMode(PIN_FEM_POWER, OUTPUT);
  digitalWrite(PIN_FEM_POWER, HIGH);
  delay(1);
  pinMode(PIN_FEM_CSD, INPUT);
  delay(1);
  t = digitalRead(PIN_FEM_CSD) ? KCT8103L : GC1109;
  pinMode(PIN_FEM_CSD, OUTPUT);
  digitalWrite(PIN_FEM_CSD, HIGH);
  if (t == GC1109) {
    pinMode(PIN_FEM_CPS, OUTPUT);
    digitalWrite(PIN_FEM_CPS, LOW);
  } else {
    pinMode(PIN_FEM_CTX, OUTPUT);
    digitalWrite(PIN_FEM_CTX, LOW);
  }
}

Type type() { return t; }
const char *name() { return t == GC1109 ? "V4.2 (GC1109)" : "V4.3 (KCT8103L)"; }

void setTx() {
  digitalWrite(PIN_FEM_POWER, HIGH);
  digitalWrite(PIN_FEM_CSD, HIGH);
  if (t == GC1109) digitalWrite(PIN_FEM_CPS, HIGH);
  else digitalWrite(PIN_FEM_CTX, HIGH);
}

void setRx() {
  digitalWrite(PIN_FEM_POWER, HIGH);
  digitalWrite(PIN_FEM_CSD, HIGH);
  if (t == GC1109) digitalWrite(PIN_FEM_CPS, LOW);
  else digitalWrite(PIN_FEM_CTX, LOW);  // LNA an
}

void off() {
  digitalWrite(PIN_FEM_CSD, LOW);
  if (t == GC1109) {
    digitalWrite(PIN_FEM_CPS, LOW);
  } else {
    digitalWrite(PIN_FEM_CTX, LOW);
    digitalWrite(PIN_FEM_POWER, LOW);
  }
}

int8_t chipPowerFor(int8_t target, int8_t *real) {
  const uint8_t *g = (t == GC1109) ? GAIN_GC1109 : GAIN_KCT8103L;
  for (int p = 21; p >= -9; p--) {
    int out = p + g[p < 0 ? 0 : p];
    if (out <= target) {
      if (real) *real = out;
      return p;
    }
  }
  if (real) *real = -9 + g[0];
  return -9;
}
}  // namespace fem
