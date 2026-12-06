// ThinkKira SX – eigene OLED-Oberfläche (128×64) wie in 0.1.3: Seiten Start, Nachrichten, Knoten, Status.
// Taste PRG: kurz = nächste Seite / nächster Eintrag, lang (0,6 s) = Aktion (Ping, Schnellantwort), 3,5 s = Ausschalten.
// Design (Designer auf devsven.de, Befehl „kira design“): D|reihenfolge|seiten|start|leiste|antwort;antwort;…
// SPDX-License-Identifier: GPL-3.0-only
#pragma once

#if defined(THINKKIRA) && defined(THINKKIRA_SX)
#include <stddef.h>

namespace ThinkKira
{
void oledSetup();                         // aus setupModule()
bool oledSetDesign(const char *line);     // false = ungültig
void oledResetDesign();
void oledDesignLine(char *out, size_t n); // aktuelles Design als D|…-Zeile
} // namespace ThinkKira
#endif
