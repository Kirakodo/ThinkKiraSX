#include "settings.h"
#include <Arduino.h>
#include <Preferences.h>

namespace settings {
Data cfg;
static Preferences prefs;
static uint32_t myId = 0;

static void defaults() {
  snprintf(cfg.name, sizeof(cfg.name), "Kira-%04X", (unsigned)(myId & 0xFFFF));
  cfg.txDbm = 22;
  cfg.screenSec = 60;
}

void load(uint32_t id) {
  myId = id;
  defaults();
  prefs.begin("kira", true);
  String n = prefs.getString("name", cfg.name);
  strncpy(cfg.name, n.c_str(), sizeof(cfg.name) - 1);
  cfg.name[sizeof(cfg.name) - 1] = 0;
  cfg.txDbm = prefs.getChar("txp", cfg.txDbm);
  cfg.screenSec = prefs.getUShort("scr", cfg.screenSec);
  prefs.end();
}

void save() {
  prefs.begin("kira", false);
  prefs.putString("name", cfg.name);
  prefs.putChar("txp", cfg.txDbm);
  prefs.putUShort("scr", cfg.screenSec);
  prefs.end();
}

void reset() {
  prefs.begin("kira", false);
  prefs.clear();
  prefs.end();
  defaults();
}
}  // namespace settings
