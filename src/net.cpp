#include "net.h"
#include <RadioLib.h>
#include <SPI.h>
#include "fem.h"
#include "pins.h"

namespace net {

enum : uint8_t { T_BEACON = 1, T_TEXT = 2 };
constexpr uint8_t MAGIC = 0x4B;  // 'K'
constexpr uint8_t VER = 1;
constexpr uint32_t BROADCAST = 0xFFFFFFFF;
constexpr uint32_t BEACON_MS = 15UL * 60UL * 1000UL;

struct __attribute__((packed)) Header {
  uint8_t magic, ver, type, hops;
  uint32_t src, dst, id;
};

static SPIClass spi(FSPI);
static SX1262 radio = new Module(PIN_LORA_NSS, PIN_LORA_DIO1, PIN_LORA_RST, PIN_LORA_BUSY, spi);
static volatile bool irq = false;
static bool radioOk = false;
static uint32_t me = 0;
static char myName[MAX_NAME + 1] = "";
static int8_t realDbm = 0;
static int8_t battery = -1;
static uint32_t nextId = 0;
static uint32_t rxN = 0, txN = 0, msgEvents = 0;
static uint32_t nextBeacon = 0;

// Duty Cycle: Sendezeit je Minute, 60 Fächer = 1 Stunde
static uint32_t dutyBucket[60] = {0};
static uint32_t dutyMinute = 0;

static Node nodes[MAX_NODES];
static size_t nNodes = 0;
static Msg msgs[MAX_MSGS];
static size_t nMsgs = 0, msgHead = 0;

// schon gesehene Pakete (src, id)
static uint64_t seen[48];
static size_t seenPos = 0;

// ein Paket zum Weiterleiten
static uint8_t relayBuf[256];
static size_t relayLen = 0;
static uint32_t relayAt = 0;

static void IRAM_ATTR onDio1() { irq = true; }

static void dutyTick() {
  uint32_t m = millis() / 60000UL;
  while (dutyMinute < m) {
    dutyMinute++;
    dutyBucket[dutyMinute % 60] = 0;
  }
}

static uint32_t dutyUsed() {
  dutyTick();
  uint32_t s = 0;
  for (auto b : dutyBucket) s += b;
  return s;
}

static bool wasSeen(uint32_t src, uint32_t id) {
  uint64_t k = ((uint64_t)src << 32) | id;
  for (auto s : seen)
    if (s == k) return true;
  seen[seenPos] = k;
  seenPos = (seenPos + 1) % (sizeof(seen) / sizeof(seen[0]));
  return false;
}

static void startRx() {
  fem::setRx();
  radio.startReceive();
}

static bool transmit(const uint8_t *data, size_t len) {
  if (!radioOk) return false;
  uint32_t air = radio.getTimeOnAir(len) / 1000;
  if (dutyUsed() + air > DUTY_LIMIT_MS) {
    Serial.println("[funk] Duty Cycle erreicht (10 %), Senden später");
    return false;
  }
  fem::setTx();
  digitalWrite(PIN_LED, HIGH);
  int st = radio.transmit(data, len);
  digitalWrite(PIN_LED, LOW);
  dutyBucket[dutyMinute % 60] += air;
  irq = false;
  startRx();
  if (st != RADIOLIB_ERR_NONE) {
    Serial.printf("[funk] Senden fehlgeschlagen (%d)\n", st);
    return false;
  }
  txN++;
  return true;
}

static Node *findNode(uint32_t id, bool create) {
  for (size_t i = 0; i < nNodes; i++)
    if (nodes[i].id == id) return &nodes[i];
  if (!create) return nullptr;
  size_t slot = nNodes;
  if (nNodes < MAX_NODES) {
    nNodes++;
  } else {  // ältesten ersetzen
    slot = 0;
    for (size_t i = 1; i < nNodes; i++)
      if (nodes[i].lastHeard < nodes[slot].lastHeard) slot = i;
  }
  Node &n = nodes[slot];
  memset(&n, 0, sizeof(n));
  n.id = id;
  n.battery = -1;
  snprintf(n.name, sizeof(n.name), "!%08lx", (unsigned long)id);
  return &n;
}

static void addMsg(uint32_t from, bool mine, const char *text, size_t len) {
  Msg &m = msgs[msgHead];
  m.from = from;
  m.time = millis();
  m.mine = mine;
  if (len > MAX_TEXT) len = MAX_TEXT;
  memcpy(m.text, text, len);
  m.text[len] = 0;
  msgHead = (msgHead + 1) % MAX_MSGS;
  if (nMsgs < MAX_MSGS) nMsgs++;
}

static size_t build(uint8_t *buf, uint8_t type, const uint8_t *payload, size_t plen) {
  Header h{MAGIC, VER, type, HOPS, me, BROADCAST, ++nextId};
  memcpy(buf, &h, sizeof(h));
  memcpy(buf + sizeof(h), payload, plen);
  wasSeen(me, h.id);
  return sizeof(h) + plen;
}

static void handle(uint8_t *buf, size_t len) {
  if (len < sizeof(Header)) return;
  Header h;
  memcpy(&h, buf, sizeof(h));
  if (h.magic != MAGIC || h.ver != VER || h.src == me) return;
  if (wasSeen(h.src, h.id)) return;
  rxN++;
  const uint8_t *p = buf + sizeof(h);
  size_t plen = len - sizeof(h);

  Node *n = findNode(h.src, true);
  n->lastHeard = millis();
  n->hops = HOPS - h.hops;
  if (n->hops == 0) {
    n->rssi = (int16_t)radio.getRSSI();
    n->snr = radio.getSNR();
  }

  if (h.type == T_BEACON && plen >= 1) {
    n->battery = (int8_t)p[0];
    size_t nl = plen - 1;
    if (nl > MAX_NAME) nl = MAX_NAME;
    if (nl) {
      memcpy(n->name, p + 1, nl);
      n->name[nl] = 0;
    }
    Serial.printf("[funk] Bake von %s (RSSI %d, SNR %.1f)\n", n->name, n->rssi, n->snr);
  } else if (h.type == T_TEXT && (h.dst == BROADCAST || h.dst == me)) {
    addMsg(h.src, false, (const char *)p, plen);
    msgEvents++;
    Serial.printf("[nachricht] %s: %s\n", n->name, msgs[(msgHead + MAX_MSGS - 1) % MAX_MSGS].text);
  }

  // weiterleiten (Flooding mit Zähler)
  if (h.hops > 0 && h.dst != me && relayLen == 0) {
    buf[3] = h.hops - 1;
    memcpy(relayBuf, buf, len);
    relayLen = len;
    relayAt = millis() + 300 + random(0, 1200);
  }
}

bool begin(uint32_t id, const char *name, int8_t targetDbm) {
  me = id;
  nextId = esp_random();
  setName(name);
  fem::detect();
  spi.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_NSS);
  int8_t chip = fem::chipPowerFor(min(targetDbm, MAX_DBM), &realDbm);
  int st = radio.begin(FREQ_MHZ, BW_KHZ, SF, CR, SYNC_WORD, chip, PREAMBLE, LORA_TCXO_VOLT, false);
  if (st != RADIOLIB_ERR_NONE) {
    Serial.printf("[funk] SX1262 Start fehlgeschlagen (%d)\n", st);
    radioOk = false;
    return false;
  }
  radio.setDio2AsRfSwitch(true);
  radio.setCurrentLimit(140);
  radio.setCRC(2);
  radio.setRxBoostedGainMode(true);
  radio.setDio1Action(onDio1);
  radioOk = true;
  startRx();
  nextBeacon = millis() + 3000 + random(0, 7000);
  Serial.printf("[funk] bereit: %.3f MHz, SF%u, BW %.0f kHz, %d dBm, FEM %s\n", FREQ_MHZ, SF, BW_KHZ,
                realDbm, fem::name());
  return true;
}

void loop() {
  if (!radioOk) return;
  if (irq) {
    irq = false;
    uint8_t buf[256];
    size_t len = radio.getPacketLength();
    if (len > sizeof(buf)) len = sizeof(buf);
    int st = radio.readData(buf, len);
    if (st == RADIOLIB_ERR_NONE) {
      digitalWrite(PIN_LED, HIGH);
      handle(buf, len);
      digitalWrite(PIN_LED, LOW);
    }
    startRx();
  }
  if (relayLen && (int32_t)(millis() - relayAt) >= 0) {
    transmit(relayBuf, relayLen);
    relayLen = 0;
  }
  if ((int32_t)(millis() - nextBeacon) >= 0) {
    sendBeacon();
    nextBeacon = millis() + BEACON_MS + random(0, 60000);
  }
}

bool sendText(const char *text) {
  size_t len = strnlen(text, MAX_TEXT);
  if (!len) return false;
  uint8_t buf[256];
  size_t n = build(buf, T_TEXT, (const uint8_t *)text, len);
  bool ok = transmit(buf, n);
  if (ok) addMsg(me, true, text, len);
  return ok;
}

bool sendBeacon() {
  uint8_t p[1 + MAX_NAME];
  p[0] = (uint8_t)battery;
  size_t nl = strlen(myName);
  memcpy(p + 1, myName, nl);
  uint8_t buf[64];
  size_t n = build(buf, T_BEACON, p, 1 + nl);
  return transmit(buf, n);
}

void setName(const char *name) {
  strncpy(myName, name, MAX_NAME);
  myName[MAX_NAME] = 0;
}

int8_t setPower(int8_t target) {
  if (target > MAX_DBM) target = MAX_DBM;
  int8_t chip = fem::chipPowerFor(target, &realDbm);
  if (radioOk) {
    radio.setOutputPower(chip);
    startRx();
  }
  return realDbm;
}

void sleep() {
  if (radioOk) radio.sleep();
  fem::off();
}

bool ok() { return radioOk; }
uint32_t myId() { return me; }
int8_t powerDbm() { return realDbm; }
float dutyPercent() { return dutyUsed() * 100.0f / 3600000.0f; }
uint32_t rxCount() { return rxN; }
uint32_t txCount() { return txN; }

size_t nodeCount() { return nNodes; }
const Node *node(size_t i) {
  if (i >= nNodes) return nullptr;
  // einfache Sortierung: zuletzt gehört zuerst
  static Node *order[MAX_NODES];
  for (size_t k = 0; k < nNodes; k++) order[k] = &nodes[k];
  for (size_t a = 1; a < nNodes; a++)
    for (size_t b = a; b > 0 && order[b]->lastHeard > order[b - 1]->lastHeard; b--) std::swap(order[b], order[b - 1]);
  return order[i];
}
const char *nameOf(uint32_t id) {
  if (id == me) return myName;
  Node *n = findNode(id, false);
  static char tmp[12];
  if (n) return n->name;
  snprintf(tmp, sizeof(tmp), "!%08lx", (unsigned long)id);
  return tmp;
}
size_t msgCount() { return nMsgs; }
const Msg *msg(size_t i) {
  if (i >= nMsgs) return nullptr;
  return &msgs[(msgHead + MAX_MSGS - 1 - i) % MAX_MSGS];
}
uint32_t newMsgEvents() { return msgEvents; }
void setBatteryPercent(int8_t pct) { battery = pct; }
}  // namespace net
