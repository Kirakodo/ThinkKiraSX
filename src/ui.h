// Oberfläche auf dem OLED 128×64, Bedienung mit der Taste PRG.
#pragma once
#include <stdint.h>

namespace ui {
void begin();
void loop();
void shortPress();     // nächste Seite / nächste Auswahl
void longPress();      // Aktion auf der Seite / auswählen
void holding(uint32_t ms);  // Taste wird gehalten (Anzeige „Ausschalten …“)
void message(const char *text, uint32_t ms = 1500);  // kurzer Hinweis
void off();
void designChanged();  // nach neuem Design aufrufen            // Abschiedsbild vor dem Ausschalten
}
