// Einstellungen, dauerhaft im Flash (NVS).
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace settings {
struct Data {
  char name[17];
  int8_t txDbm;          // Ziel-Sendeleistung
  uint16_t screenSec;    // Bildschirm aus nach … s (0 = nie)
};
extern Data cfg;

// Design (Designer auf devsven.de). Zeile: D|reihenfolge|seiten|start|leiste|antwort;antwort;…
//  reihenfolge: Ziffern 0–3 (0 Start, 1 Nachrichten, 2 Knoten, 3 Status), seiten: welche an (Status immer an)
//  start: Bausteine der Startseite (Buchstaben), leiste: Statuszeile (Buchstaben)
constexpr int MAX_REPLIES = 10;
constexpr int MAX_REPLY_LEN = 24;
struct Design {
  char order[5];       // z. B. "0123"
  char pages[5];       // an: z. B. "0123"
  char start[9];       // n Name, k Knoten, m Nachrichten, l letzte Nachricht, s Signal, b Akku, u Laufzeit, h Hinweis
  char bar[6];         // p Akku-%, i Akku-Symbol, k Knoten, m Nachrichten
  char replies[MAX_REPLIES][MAX_REPLY_LEN + 1];
  uint8_t nReplies;
};
extern Design design;
bool setDesign(const char *line, bool persist = true);  // false = ungültig
void designLine(char *out, size_t n);
void resetDesign();
void load(uint32_t id);
void save();
void reset();
}
