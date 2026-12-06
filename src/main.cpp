// ThinkKiraSX – eigene Firmware für das LoRa V4 Kit (Heltec WiFi LoRa 32 V4, SX1262 + ESP32-S3)
#include <Arduino.h>
#include "custom/features.h"
#include "fem.h"
#include "net.h"
#include "pins.h"
#include "power.h"
#include "settings.h"
#include "ui.h"

static uint32_t myId = 0;

// ---------- Taste PRG: kurz / lang / sehr lang ----------
static constexpr uint32_t LONG_MS = 600;
static constexpr uint32_t OFF_MS = 3500;
static bool btnDown = false;
static uint32_t btnSince = 0;

static void buttonLoop() {
  bool down = digitalRead(PIN_BUTTON) == LOW;
  uint32_t now = millis();
  if (down && !btnDown) {
    btnDown = true;
    btnSince = now;
  } else if (down && btnDown) {
    uint32_t held = now - btnSince;
    ui::holding(held);
    if (held >= OFF_MS) {
      Serial.println("[kira] Ausschalten");
      ui::off();
      power::shutdown();
    }
  } else if (!down && btnDown) {
    btnDown = false;
    uint32_t held = now - btnSince;
    ui::holding(0);
    if (held < 40) return;  // Prellen
    if (held < LONG_MS) ui::shortPress();
    else if (held < 1500) ui::longPress();
    // 1,5–3,5 s: Ausschalten abgebrochen
  }
}

// ---------- USB-Befehle ----------
static void printInfo() {
  Serial.printf("ThinkKira SX v%s\n", THINKKIRA_VERSION);
  Serial.printf("  Name: %s  ID: !%08lx\n", settings::cfg.name, (unsigned long)myId);
  Serial.printf("  Board: Heltec WiFi LoRa 32 V4, FEM %s\n", fem::name());
  Serial.printf("  Funk: %s, %.3f MHz, SF%u, BW %.0f kHz, %d dBm, Duty %.2f %% (max 10 %%)\n",
                net::ok() ? "ok" : "FEHLER", net::FREQ_MHZ, net::SF, net::BW_KHZ, net::powerDbm(), net::dutyPercent());
  Serial.printf("  Gesendet %lu, empfangen %lu, Knoten %u\n", (unsigned long)net::txCount(),
                (unsigned long)net::rxCount(), (unsigned)net::nodeCount());
  if (power::percent() < 0) Serial.println("  Akku: keiner erkannt (USB)");
  else Serial.printf("  Akku: %.2f V, %d %%\n", power::volts(), power::percent());
  Serial.printf("  Bildschirm aus nach %u s, Laufzeit %lu min\n", settings::cfg.screenSec,
                (unsigned long)(millis() / 60000));
}

static void printHelp() {
  Serial.println("Befehle (mit oder ohne \"kira \" davor):");
  Serial.println("  help              diese Hilfe");
  Serial.println("  info              Version, Funk, Akku");
  Serial.println("  send <text>       Nachricht an alle senden");
  Serial.println("  msgs              letzte Nachrichten");
  Serial.println("  nodes             gehörte Geräte");
  Serial.println("  ping              Bake senden (Name + Akku)");
  Serial.println("  name <name>       Gerätename (max. 16 Zeichen)");
  Serial.println("  power <dBm>       Sendeleistung 0..27");
  Serial.println("  screen <s>        Bildschirm aus nach s Sekunden (0 = nie)");
  Serial.println("  cfg               alles maschinenlesbar (für den Konfigurator)");
  Serial.println("  design            Design ausgeben (für den Designer)");
  Serial.println("  design D|…        Design setzen, design reset = Standard");
  Serial.println("  factory           Einstellungen zurücksetzen");
  Serial.println("  reboot            Neustart");
  Serial.println("  off               Ausschalten (PRG weckt)");
}

static void command(String line) {
  line.trim();
  if (line.startsWith("kira ")) line = line.substring(5);
  else if (line == "kira") line = "help";
  line.trim();
  if (!line.length()) return;
  int sp = line.indexOf(' ');
  String cmd = sp < 0 ? line : line.substring(0, sp);
  String arg = sp < 0 ? "" : line.substring(sp + 1);
  arg.trim();
  cmd.toLowerCase();

  if (cmd == "help" || cmd == "?") printHelp();
  else if (cmd == "info") printInfo();
  else if (cmd == "reboot") { Serial.println("Neustart …"); delay(200); ESP.restart(); }
  else if (cmd == "send") {
    if (!arg.length()) Serial.println("Text fehlt: send <text>");
    else Serial.println(net::sendText(arg.c_str()) ? "gesendet" : "nicht gesendet");
  } else if (cmd == "ping") Serial.println(net::sendBeacon() ? "Bake gesendet" : "nicht gesendet");
  else if (cmd == "msgs") {
    if (!net::msgCount()) Serial.println("keine Nachrichten");
    for (size_t i = net::msgCount(); i-- > 0;) {
      const net::Msg *m = net::msg(i);
      Serial.printf("  [vor %lus] %s: %s\n", (unsigned long)((millis() - m->time) / 1000),
                    m->mine ? "Ich" : net::nameOf(m->from), m->text);
    }
  } else if (cmd == "nodes") {
    if (!net::nodeCount()) Serial.println("noch niemand gehört");
    for (size_t i = 0; i < net::nodeCount(); i++) {
      const net::Node *n = net::node(i);
      Serial.printf("  %-16s !%08lx  vor %lus  RSSI %d  SNR %.1f  Hops %u  Akku %d%%\n", n->name,
                    (unsigned long)n->id, (unsigned long)((millis() - n->lastHeard) / 1000), n->rssi, n->snr,
                    n->hops, n->battery);
    }
  } else if (cmd == "name") {
    if (!arg.length() || arg.length() > 16 || arg.indexOf('|') >= 0) Serial.println("E|name: 1..16 Zeichen, ohne |");
    else {
      strncpy(settings::cfg.name, arg.c_str(), sizeof(settings::cfg.name) - 1);
      settings::cfg.name[sizeof(settings::cfg.name) - 1] = 0;
      settings::save();
      net::setName(settings::cfg.name);
      Serial.printf("Name: %s\n", settings::cfg.name);
    }
  } else if (cmd == "power") {
    int d = arg.toInt();
    if (!arg.length() || d < 0 || d > net::MAX_DBM) Serial.printf("power <0..%d>\n", net::MAX_DBM);
    else {
      settings::cfg.txDbm = d;
      settings::save();
      Serial.printf("Sendeleistung: %d dBm (Ziel %d)\n", net::setPower(d), d);
    }
  } else if (cmd == "screen") {
    int s = arg.toInt();
    if (!arg.length() || s < 0 || s > 3600) Serial.println("screen <0..3600>");
    else {
      settings::cfg.screenSec = s;
      settings::save();
      Serial.printf("Bildschirm aus nach %d s\n", s);
    }
  } else if (cmd == "cfg") {
    // maschinenlesbar für den Konfigurator auf devsven.de
    Serial.printf("V|%s\n", THINKKIRA_VERSION);
    Serial.printf("I|%08lx|%s|%d|%.3f|%d|%.2f|%lu|%lu|%.2f|%d|%lu\n", (unsigned long)myId,
                  fem::type() == fem::GC1109 ? "V4.2" : "V4.3", net::ok() ? 1 : 0, net::FREQ_MHZ, net::powerDbm(),
                  net::dutyPercent(), (unsigned long)net::txCount(), (unsigned long)net::rxCount(), power::volts(),
                  power::percent(), (unsigned long)(millis() / 1000));
    Serial.printf("C|%s|%d|%u\n", settings::cfg.name, settings::cfg.txDbm, settings::cfg.screenSec);
    for (size_t i = 0; i < net::nodeCount(); i++) {
      const net::Node *n = net::node(i);
      Serial.printf("N|%08lx|%lu|%d|%.1f|%u|%d|%s\n", (unsigned long)n->id,
                    (unsigned long)((millis() - n->lastHeard) / 1000), n->rssi, n->snr, n->hops, n->battery, n->name);
    }
    for (size_t i = net::msgCount(); i-- > 0;) {
      const net::Msg *m = net::msg(i);
      Serial.printf("M|%lu|%d|%s|%s\n", (unsigned long)((millis() - m->time) / 1000), m->mine ? 1 : 0,
                    m->mine ? settings::cfg.name : net::nameOf(m->from), m->text);
    }
    Serial.println("Z|");
  } else if (cmd == "design") {
    if (arg == "reset") settings::resetDesign();
    else if (arg.length() && !settings::setDesign(arg.c_str())) {
      Serial.println("E|design ungültig");
      return;
    }
    if (arg.length()) ui::designChanged();
    char line[400];
    settings::designLine(line, sizeof(line));
    Serial.printf("V|%s\n%s\n", THINKKIRA_VERSION, line);
  } else if (cmd == "factory") {
    settings::reset();
    Serial.println("Einstellungen zurückgesetzt, Neustart …");
    delay(200);
    ESP.restart();
  } else if (cmd == "off") {
    ui::off();
    power::shutdown();
  } else Serial.printf("Unbekannt: %s (help)\n", cmd.c_str());
}

static void serialLoop() {
  static String buf;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r' || c == '\n') {
      if (buf.length()) command(buf);
      buf = "";
    } else if (buf.length() < 400) {
      buf += c;
    }
  }
}

void setup() {
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  Serial.begin(115200);
  delay(300);

  myId = (uint32_t)(ESP.getEfuseMac() & 0xFFFFFFFF);
  settings::load(myId);

  ui::begin();
  power::begin();
  net::begin(myId, settings::cfg.name, settings::cfg.txDbm);

  Serial.printf("\nThinkKira SX v%s – \"kira help\" für Befehle\n", THINKKIRA_VERSION);
  printInfo();
  if (!net::ok()) ui::message("Funk-Fehler!", 3000);

  // nach dem Aufwachen: Taste erst loslassen lassen
  while (digitalRead(PIN_BUTTON) == LOW) delay(10);
}

void loop() {
  buttonLoop();
  serialLoop();
  net::loop();
  power::update();
  ui::loop();
  delay(5);
}
