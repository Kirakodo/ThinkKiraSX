// Akku messen und Ausschalten (Deep Sleep, Wecken mit PRG).
#pragma once
#include <stdint.h>

namespace power {
void begin();
void update();           // alle 30 s messen
float volts();           // 0 = kein Akku erkannt
int8_t percent();        // -1 = kein Akku
void shutdown();         // Gerät aus, PRG weckt
}
