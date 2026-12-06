// Kira-Funk: eigenes LoRa-Netz im EU868-Teilband 869,4–869,65 MHz (27 dBm, 10 % Duty Cycle).
#pragma once
#include <Arduino.h>

namespace net {

constexpr float FREQ_MHZ = 869.525f;
constexpr float BW_KHZ = 250.0f;
constexpr uint8_t SF = 11;
constexpr uint8_t CR = 5;
constexpr uint8_t SYNC_WORD = 0x12;     // privates Netz (nicht Meshtastic)
constexpr uint16_t PREAMBLE = 16;
constexpr int8_t MAX_DBM = 27;          // EU868-Grenze in diesem Teilband
constexpr uint32_t DUTY_LIMIT_MS = 360000;  // 10 % pro Stunde
constexpr uint8_t HOPS = 3;             // Weiterleitungen über andere Geräte
constexpr size_t MAX_TEXT = 160;
constexpr size_t MAX_NAME = 16;
constexpr size_t MAX_NODES = 32;
constexpr size_t MAX_MSGS = 20;

struct Node {
  uint32_t id;
  char name[MAX_NAME + 1];
  uint32_t lastHeard;   // millis()
  int16_t rssi;
  float snr;
  int8_t battery;       // %, -1 = unbekannt
  uint8_t hops;         // 0 = direkt gehört
};

struct Msg {
  uint32_t from;
  uint32_t time;        // millis()
  bool mine;
  char text[MAX_TEXT + 1];
};

bool begin(uint32_t myId, const char *myName, int8_t targetDbm);
void loop();                       // Empfang, Weiterleiten, Bake
bool sendText(const char *text);   // an alle
bool sendBeacon();
void setName(const char *name);
int8_t setPower(int8_t targetDbm); // liefert echte Ausgangsleistung
void sleep();

bool ok();
uint32_t myId();
int8_t powerDbm();
float dutyPercent();               // genutzte Sendezeit der letzten Stunde in % (Grenze 10 %)
uint32_t rxCount();
uint32_t txCount();

size_t nodeCount();
const Node *node(size_t i);        // sortiert: zuletzt gehört zuerst
const char *nameOf(uint32_t id);   // Name oder "!xxxxxxxx"
size_t msgCount();
const Msg *msg(size_t i);          // 0 = neueste
uint32_t newMsgEvents();           // zählt hoch bei jeder empfangenen Nachricht

void setBatteryPercent(int8_t pct);
}
