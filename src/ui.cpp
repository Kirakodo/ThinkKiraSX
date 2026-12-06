#include "ui.h"
#include <Arduino.h>
#include <SSD1306Wire.h>
#include <Wire.h>
#include "custom/features.h"
#include "fem.h"
#include "net.h"
#include "pins.h"
#include "power.h"
#include "settings.h"

namespace ui {

enum Page { P_START, P_MSGS, P_NODES, P_STATUS, P_COUNT };
static const char *QUICK[] = {"OK", "Ja", "Nein", "Bin unterwegs", "Komme gleich", "Alles gut", "Ruf mich an", "Brauche Hilfe", "« Zurück"};
static const int N_QUICK = sizeof(QUICK) / sizeof(QUICK[0]);

static SSD1306Wire display(OLED_ADDR, PIN_OLED_SDA, PIN_OLED_SCL, GEOMETRY_128_64);
static int page = P_START;
static bool screenOn = true;
static uint32_t lastInput = 0;
static uint32_t lastDraw = 0;
static uint32_t lastMsgEvents = 0;
static bool quickMode = false;
static int quickSel = 0;
static char toast[40] = "";
static uint32_t toastUntil = 0;
static uint32_t holdMs = 0;
static int scroll = 0;

static void wake() {
  lastInput = millis();
  if (!screenOn) {
    display.displayOn();
    screenOn = true;
  }
}

static void age(char *out, size_t n, uint32_t since) {
  uint32_t s = (millis() - since) / 1000;
  if (s < 60) snprintf(out, n, "%lus", (unsigned long)s);
  else if (s < 3600) snprintf(out, n, "%lum", (unsigned long)(s / 60));
  else snprintf(out, n, "%luh", (unsigned long)(s / 3600));
}

static void statusBar(const char *title) {
  display.setFont(ArialMT_Plain_10);
  display.setTextAlignment(TEXT_ALIGN_LEFT);
  display.drawString(0, 0, title);
  // Akku
  int8_t p = power::percent();
  char b[8];
  if (p < 0) snprintf(b, sizeof(b), "USB");
  else snprintf(b, sizeof(b), "%d%%", p);
  display.setTextAlignment(TEXT_ALIGN_RIGHT);
  display.drawString(108, 0, b);
  display.drawRect(110, 2, 15, 8);
  display.fillRect(125, 4, 2, 4);
  if (p > 0) display.fillRect(112, 4, (p * 11) / 100 + 1, 4);
  display.drawHorizontalLine(0, 12, 128);
  // Seitenpunkte
  for (int i = 0; i < P_COUNT; i++) {
    int x = 128 / 2 - P_COUNT * 4 + i * 8 + 2;
    if (i == page) display.fillCircle(x, 62, 1);
    else display.setPixel(x, 62);
  }
}

static void drawStart() {
  statusBar("ThinkKira SX");
  display.setTextAlignment(TEXT_ALIGN_CENTER);
  display.setFont(ArialMT_Plain_16);
  display.drawString(64, 15, settings::cfg.name);
  display.setFont(ArialMT_Plain_10);
  char line[48];
  snprintf(line, sizeof(line), "%u Knoten  |  %u Nachr.", (unsigned)net::nodeCount(), (unsigned)net::msgCount());
  display.drawString(64, 34, line);
  if (!net::ok()) display.drawString(64, 46, "Funk-Fehler!");
  else display.drawString(64, 46, "lang drücken = Ping");
}

static void drawMsgs() {
  if (quickMode) {
    statusBar("Antwort wählen");
    display.setTextAlignment(TEXT_ALIGN_LEFT);
    int first = quickSel > 3 ? quickSel - 3 : 0;
    for (int i = 0; i < 4 && first + i < N_QUICK; i++) {
      int idx = first + i;
      int y = 14 + i * 11;
      if (idx == quickSel) {
        display.fillRect(0, y, 128, 11);
        display.setColor(BLACK);
        display.drawString(2, y - 1, QUICK[idx]);
        display.setColor(WHITE);
      } else {
        display.drawString(2, y - 1, QUICK[idx]);
      }
    }
    return;
  }
  statusBar("Nachrichten");
  display.setTextAlignment(TEXT_ALIGN_LEFT);
  if (net::msgCount() == 0) {
    display.drawString(0, 16, "Noch keine Nachrichten.");
    display.drawString(0, 34, "lang drücken = Antwort");
    return;
  }
  // neueste Nachricht groß, darunter ältere
  int y = 13;
  for (size_t i = 0; i < net::msgCount() && y < 52; i++) {
    const net::Msg *m = net::msg(i);
    char head[40], a[8];
    age(a, sizeof(a), m->time);
    snprintf(head, sizeof(head), "%s (%s)", m->mine ? "Ich" : net::nameOf(m->from), a);
    display.drawString(0, y, head);
    y += 10;
    if (i == 0) {
      display.drawStringMaxWidth(0, y, 128, m->text);
      uint16_t w = display.getStringWidth(m->text);  // Zeilen grob schätzen
      y += 10 * (1 + w / 128);
    } else {
      display.drawString(6, y, m->text);
      y += 10;
    }
  }
}

static void drawNodes() {
  statusBar("Knoten");
  display.setTextAlignment(TEXT_ALIGN_LEFT);
  size_t n = net::nodeCount();
  if (n == 0) {
    display.drawString(0, 16, "Noch niemand gehört.");
    return;
  }
  if (scroll > (int)n - 1) scroll = 0;
  for (size_t i = 0; i < 4 && scroll + i < n; i++) {
    const net::Node *k = net::node(scroll + i);
    char a[8], r[16];
    age(a, sizeof(a), k->lastHeard);
    if (k->hops == 0) snprintf(r, sizeof(r), "%ddB %s", k->rssi, a);
    else snprintf(r, sizeof(r), "%uH %s", k->hops, a);
    int y = 13 + i * 12;
    display.setTextAlignment(TEXT_ALIGN_LEFT);
    display.drawString(0, y, k->name);
    display.setTextAlignment(TEXT_ALIGN_RIGHT);
    display.drawString(128, y, r);
  }
}

static void drawStatus() {
  statusBar("Status");
  display.setTextAlignment(TEXT_ALIGN_LEFT);
  char l[48];
  snprintf(l, sizeof(l), "v%s  FEM %s", THINKKIRA_VERSION, fem::type() == fem::GC1109 ? "V4.2" : "V4.3");
  display.drawString(0, 13, l);
  snprintf(l, sizeof(l), "%.3f MHz  %d dBm", net::FREQ_MHZ, net::powerDbm());
  display.drawString(0, 24, l);
  snprintf(l, sizeof(l), "Duty %.1f%%  TX %lu RX %lu", net::dutyPercent(), (unsigned long)net::txCount(),
           (unsigned long)net::rxCount());
  display.drawString(0, 35, l);
  uint32_t up = millis() / 60000;
  snprintf(l, sizeof(l), "Akku %.2f V  Lauf %luh%02lum", power::volts(), (unsigned long)(up / 60),
           (unsigned long)(up % 60));
  display.drawString(0, 46, l);
}

static void draw() {
  display.clear();
  display.setColor(WHITE);
  if (holdMs >= 1500) {
    display.setTextAlignment(TEXT_ALIGN_CENTER);
    display.setFont(ArialMT_Plain_16);
    display.drawString(64, 14, "Ausschalten");
    display.setFont(ArialMT_Plain_10);
    display.drawString(64, 34, "weiter halten …");
    int w = min<uint32_t>(holdMs - 1500, 2000) * 120 / 2000;
    display.drawRect(4, 50, 120, 8);
    display.fillRect(4, 50, w, 8);
  } else if (millis() < toastUntil) {
    display.setTextAlignment(TEXT_ALIGN_CENTER);
    display.setFont(ArialMT_Plain_16);
    display.drawStringMaxWidth(64, 18, 124, toast);
  } else {
    switch (page) {
      case P_START: drawStart(); break;
      case P_MSGS: drawMsgs(); break;
      case P_NODES: drawNodes(); break;
      case P_STATUS: drawStatus(); break;
    }
  }
  display.display();
}

void begin() {
  pinMode(PIN_VEXT, OUTPUT);
  digitalWrite(PIN_VEXT, LOW);  // Strom für OLED an
  delay(50);
  pinMode(PIN_OLED_RST, OUTPUT);
  digitalWrite(PIN_OLED_RST, LOW);
  delay(20);
  digitalWrite(PIN_OLED_RST, HIGH);
  delay(20);
  display.init();
  display.flipScreenVertically();
  display.setFont(ArialMT_Plain_10);
  display.clear();
  display.setTextAlignment(TEXT_ALIGN_CENTER);
  display.setFont(ArialMT_Plain_16);
  display.drawString(64, 16, "ThinkKira SX");
  display.setFont(ArialMT_Plain_10);
  display.drawString(64, 38, "v" THINKKIRA_VERSION);
  display.display();
  lastInput = millis();
  lastMsgEvents = net::newMsgEvents();
}

void loop() {
  // neue Nachricht: Bildschirm an, Nachrichtenseite zeigen
  if (net::newMsgEvents() != lastMsgEvents) {
    lastMsgEvents = net::newMsgEvents();
    wake();
    quickMode = false;
    page = P_MSGS;
    lastDraw = 0;
  }
  if (screenOn && settings::cfg.screenSec && millis() - lastInput > settings::cfg.screenSec * 1000UL && holdMs == 0) {
    display.displayOff();
    screenOn = false;
    quickMode = false;
  }
  if (screenOn && millis() - lastDraw > 250) {
    lastDraw = millis();
    draw();
  }
}

void shortPress() {
  bool wasOff = !screenOn;
  wake();
  if (wasOff) return;  // erster Druck weckt nur
  if (quickMode) {
    quickSel = (quickSel + 1) % N_QUICK;
  } else if (page == P_NODES && net::nodeCount() > 4 && scroll + 4 < (int)net::nodeCount()) {
    scroll += 4;
  } else {
    scroll = 0;
    page = (page + 1) % P_COUNT;
  }
  lastDraw = 0;
}

void longPress() {
  bool wasOff = !screenOn;
  wake();
  if (wasOff) return;
  if (page == P_START) {
    message(net::sendBeacon() ? "Ping gesendet" : "Senden geht nicht");
  } else if (page == P_MSGS) {
    if (!quickMode) {
      quickMode = true;
      quickSel = 0;
    } else {
      quickMode = false;
      if (quickSel == N_QUICK - 1) return;  // Zurück
      message(net::sendText(QUICK[quickSel]) ? "Gesendet" : "Senden geht nicht");
    }
  } else if (page == P_STATUS) {
    message(net::sendBeacon() ? "Ping gesendet" : "Senden geht nicht");
  }
  lastDraw = 0;
}

void holding(uint32_t ms) {
  if (ms >= 1500) wake();
  if ((ms >= 1500) != (holdMs >= 1500) || ms >= 1500) lastDraw = 0;
  holdMs = ms;
}

void message(const char *text, uint32_t ms) {
  strncpy(toast, text, sizeof(toast) - 1);
  toast[sizeof(toast) - 1] = 0;
  toastUntil = millis() + ms;
  wake();
  lastDraw = 0;
}

void off() {
  display.clear();
  display.setTextAlignment(TEXT_ALIGN_CENTER);
  display.setFont(ArialMT_Plain_16);
  display.drawString(64, 14, "Aus");
  display.setFont(ArialMT_Plain_10);
  display.drawString(64, 38, "PRG drücken = an");
  display.display();
  delay(1200);
  display.displayOff();
}
}  // namespace ui
