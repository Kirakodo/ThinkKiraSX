#include "settings.h"
#include <Arduino.h>
#include <Preferences.h>

namespace settings {
static Preferences prefs;
Data cfg;
Design design;
static const char *DEFAULT_DESIGN = "D|0123|0123|nkmh|pik|OK;Ja;Nein;Bin unterwegs;Komme gleich;Alles gut;Ruf mich an;Brauche Hilfe";

static bool validSet(const char *s, const char *allowed, size_t maxLen) {
  size_t n = strlen(s);
  if (n > maxLen) return false;
  for (size_t i = 0; i < n; i++) {
    if (!strchr(allowed, s[i])) return false;
    for (size_t k = 0; k < i; k++)
      if (s[k] == s[i]) return false;  // doppelt
  }
  return true;
}

bool setDesign(const char *line, bool persist) {
  if (strncmp(line, "D|", 2)) return false;
  char buf[400];
  strncpy(buf, line + 2, sizeof(buf) - 1);
  buf[sizeof(buf) - 1] = 0;
  char *f[5] = {0};
  char *p = buf;
  for (int i = 0; i < 5; i++) {
    f[i] = p;
    char *bar = strchr(p, '|');
    if (i < 4) {
      if (!bar) return false;
      *bar = 0;
      p = bar + 1;
    }
  }
  Design d{};
  if (strlen(f[0]) != 4 || !validSet(f[0], "0123", 4)) return false;
  if (!validSet(f[1], "0123", 4)) return false;
  if (!validSet(f[2], "nkmlsbuh", 8) || !validSet(f[3], "pikm", 5)) return false;
  strcpy(d.order, f[0]);
  strcpy(d.pages, f[1]);
  if (!strchr(d.pages, '3')) strcat(d.pages, "3");  // Status immer an
  strcpy(d.start, f[2]);
  strcpy(d.bar, f[3]);
  char *r = f[4];
  while (r && *r && d.nReplies < MAX_REPLIES) {
    char *semi = strchr(r, ';');
    if (semi) *semi = 0;
    size_t n = strlen(r);
    if (n > MAX_REPLY_LEN) return false;
    if (n) strcpy(d.replies[d.nReplies++], r);
    r = semi ? semi + 1 : nullptr;
  }
  design = d;
  if (persist) {
    char out[400];
    designLine(out, sizeof(out));
    prefs.begin("kira", false);
    prefs.putString("design", out);
    prefs.end();
  }
  return true;
}

void designLine(char *out, size_t n) {
  int w = snprintf(out, n, "D|%s|%s|%s|%s|", design.order, design.pages, design.start, design.bar);
  for (int i = 0; i < design.nReplies && w < (int)n; i++)
    w += snprintf(out + w, n - w, "%s%s", i ? ";" : "", design.replies[i]);
}

void resetDesign() {
  setDesign(DEFAULT_DESIGN, false);
  prefs.begin("kira", false);
  prefs.remove("design");
  prefs.end();
}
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
  String d = prefs.getString("design", DEFAULT_DESIGN);
  prefs.end();
  if (!setDesign(d.c_str(), false)) setDesign(DEFAULT_DESIGN, false);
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
  setDesign(DEFAULT_DESIGN, false);
}
}  // namespace settings
