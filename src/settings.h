// Einstellungen, dauerhaft im Flash (NVS).
#pragma once
#include <stdint.h>

namespace settings {
struct Data {
  char name[17];
  int8_t txDbm;          // Ziel-Sendeleistung
  uint16_t screenSec;    // Bildschirm aus nach … s (0 = nie)
};
extern Data cfg;
void load(uint32_t id);
void save();
void reset();
}
