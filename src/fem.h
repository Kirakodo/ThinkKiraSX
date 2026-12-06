// Steuerung des LoRa-Front-Ends (Verstärker). V4.2 = GC1109, V4.3 = KCT8103L.
#pragma once
#include <stdint.h>

namespace fem {
enum Type : uint8_t { GC1109 = 0, KCT8103L = 1 };

void detect();          // beim Start: Revision erkennen, FEM einschalten
Type type();
const char *name();     // "V4.2 (GC1109)" / "V4.3 (KCT8103L)"
void setTx();
void setRx();
void off();             // vor Deep Sleep
// Ziel-Ausgangsleistung (dBm) → Einstellung für den SX1262
int8_t chipPowerFor(int8_t targetDbm, int8_t *realDbm);
}
