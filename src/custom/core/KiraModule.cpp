// SPDX-License-Identifier: GPL-3.0-only
#ifdef THINKKIRA
#include "KiraDiag.h"
#include "KiraModule.h"
#include "KiraCli.h"
#include "main.h"
#include "RTC.h"
#include <algorithm>
#include <deque>
#include "KiraMessages.h"
#include "KiraRadio.h"
#include "KiraSettings.h"
#include "KiraMqtt.h"
#if !MESHTASTIC_EXCLUDE_MQTT
#include "mqtt/MQTT.h"
#endif
#include "KiraSystem.h"
#include "KiraTime.h"
#include "KiraPower.h"
#include "KiraSaver.h"
#include "KiraLang.h"
#include "KiraLive.h"
#include "KiraWifi.h"
#include "KiraUpdate.h"
#ifdef THINKKIRA_SX
#include "custom/ui/KiraOled.h"
#endif
#include "PowerStatus.h"
#include "MeshService.h"
#include "NodeDB.h"
#include "modules/NodeInfoModule.h"
#include "configuration.h"
#include "main.h"
#include <cstdlib>
#include <cstring>

#if HAS_WIFI
#include <WiFi.h>
#endif
#ifdef ARCH_ESP32
#include <esp_system.h>
#endif

namespace ThinkKira
{
static uint16_t findCount = 0;
static uint32_t findSecs = 0;
uint16_t findSeq()
{
    return findCount;
}
uint32_t findSeconds()
{
    return findSecs;
}

// 0 aus oder nicht verbunden, 1 verbunden (WLAN), 2 läuft über Programm/App (MQTT Client Proxy)
unsigned mqttState()
{
#if !MESHTASTIC_EXCLUDE_MQTT
    if (moduleConfig.mqtt.enabled && mqtt)
        return moduleConfig.mqtt.proxy_to_client_enabled ? 2 : mqtt->isConnectedDirectly() ? 1 : 0;
#endif
    return 0;
}

KiraModule *kiraModule = nullptr;

ProcessMessage KiraModule::handleReceived(const meshtastic_MeshPacket &mp)
{
    char cmd[240] = {0};
    size_t n = mp.decoded.payload.size < sizeof(cmd) - 1 ? mp.decoded.payload.size : sizeof(cmd) - 1;
    memcpy(cmd, mp.decoded.payload.bytes, n);

    statCmds++;
    if (isFromUs(&mp))
        handleLocal(cmd);
    else
        handleRemote(mp, cmd);
    return ProcessMessage::STOP;
}

void KiraModule::handleLocal(char *cmd)
{
    if (!strncmp(cmd, "c|", 2)) // Textkonsole (KiraCli.h): c|help → c|zeile\nzeile …, c|end
        cliPort(cmd + 2, true);
    else if (!strcmp(cmd, "wifiscan"))
        wifiScan();
    else if (!strcmp(cmd, "wifil") || !strncmp(cmd, "wifid|", 6) || !strncmp(cmd, "wifie|", 6)) {
        // gemerkte WLANs (ab 0.8.11): wifil → Wm|nr|ssid …, Wm|end|anzahl; wifid|nr löscht eins;
        // wifie|nr(-1 = neu)|pw behalten(0/1)|ssid|passwort ändert/legt an (Passwörter gehen nie zurück an die Webseite)
        if (cmd[4] == 'd')
            wifiForget(atoi(cmd + 6));
        else if (cmd[4] == 'e') {
            char *f[4] = {nullptr};
            char *p = cmd + 6;
            for (int i = 0; i < 4 && p; i++) {
                f[i] = p;
                p = i < 3 ? strchr(p, '|') : nullptr; // Passwort darf | enthalten
                if (p)
                    *p++ = 0;
            }
            if (!f[3] || !wifiSet(atoi(f[0]), f[2], f[3], f[1][0] == '1'))
                reply("err|WLAN: Name 1–32 Zeichen ohne |, Passwort leer oder 8–63 Zeichen, höchstens 8 Netze");
        }
        std::vector<std::string> v = wifiSaved();
        char line[64];
        for (size_t i = 0; i < v.size(); i++) {
            snprintf(line, sizeof(line), "Wm|%u|%s", (unsigned)i, v[i].c_str());
            reply(line);
        }
        snprintf(line, sizeof(line), "Wm|end|%u", (unsigned)v.size());
        reply(line);
    }
    else if (!strcmp(cmd, "get"))
        sendMode();
#ifdef THINKKIRA_SX
    else if (!strcmp(cmd, "kget") || !strncmp(cmd, "kset|design=", 12)) {
        // Designer per USB/Bluetooth (wie ThinkKiraGAT): kget -> k|order=…, k|pages=…, k|start=…, k|bar=…, k|replies=…,
        // k|end|version; kset|design=D|… -> k|ok|design oder err|…
        if (cmd[1] == 's') {
            if (!oledSetDesign(cmd + 12)) {
                reply("err|Design ungültig");
                return;
            }
            reply("k|ok|design");
        }
        char d[400], line[300];
        oledDesignLine(d, sizeof(d));
        static const char *keys[] = {"order", "pages", "start", "bar", "replies"};
        char *p = strchr(d, '|'); // hinter „D“
        for (int i = 0; i < 5 && p; i++) {
            char *f = p + 1;
            p = i < 4 ? strchr(f, '|') : nullptr;
            if (p)
                *p = 0;
            snprintf(line, sizeof(line), "k|%s=%s", keys[i], f);
            reply(line);
        }
        snprintf(line, sizeof(line), "k|end|%s", THINKKIRA_VERSION);
        reply(line);
    }
#endif
    else if (!strcmp(cmd, "hb")) // Lebenszeichen für die Webseite (erkennt so einen Neustart des Geräts)
        replyNow("hb");
    else if (!strcmp(cmd, "upd") || !strncmp(cmd, "upd|", 4)) // Fern-Update per WLAN (z. B. Jarvis)
        updCommand(cmd);
    else if (!strcmp(cmd, "info"))
        sendInfo();
    else if (!strcmp(cmd, "stats"))
        sendStats();
    else if (!strcmp(cmd, "find") || !strncmp(cmd, "find|", 5)) { // Gerät suchen: blinken + Hinweis, Antwort F|sekunden
        int sek = cmd[4] == '|' ? atoi(cmd + 5) : 30;
        if (sek < 0) sek = 0;
        if (sek > 120) sek = 120;
        findSecs = (uint32_t)sek;
        findCount++;
        char b[16];
        snprintf(b, sizeof(b), "F|%d", sek);
        reply(b);
    } else if (!strcmp(cmd, "ping")) {
        pingFromClient = true;
        if (!sendPing())
            reply("err|Ping konnte nicht gesendet werden");
    } else if (!strcmp(cmd, "live") || !strncmp(cmd, "live|", 5)) { // Live-Standort (ab 0.8.6): live|an|sekunden|name|url → lv|an|sek|status|name|url
        Settings &s = settings();
        if (cmd[4] == '|') {
            char *on = cmd + 5, *ev = strchr(on, '|'), *nm = ev ? strchr(ev + 1, '|') : nullptr;
            char *url = nm ? strchr(nm + 1, '|') : nullptr;
            if (url && strlen(url + 1) < sizeof(s.liveUrl) && (size_t)(url - nm - 1) < sizeof(s.liveName)) {
                liveSet(atoi(on) != 0);
                s.liveEvery = (uint16_t)std::min(3600, std::max(15, atoi(ev + 1)));
                memcpy(s.liveName, nm + 1, url - nm - 1);
                s.liveName[url - nm - 1] = 0;
                strcpy(s.liveUrl, url + 1);
                saveSettings();
                s.uiRev++;
            } else
                reply("err|Live-Standort: Angaben ungültig");
        }
        std::string r = std::string("lv|") + (s.liveOn ? "1" : "0") + "|" + std::to_string(s.liveEvery) + "|" + liveStatus() + "|" +
                        s.liveName + "|" + s.liveUrl;
        reply(r.c_str());
    }
    else if (!strcmp(cmd, "lang") || !strncmp(cmd, "lang|", 5)) { // Sprache (ab 0.8.3): lang|de / lang|en, Antwort lg|de|en
        if (cmd[4] == '|' && (!strcmp(cmd + 5, "en") || !strcmp(cmd + 5, "de")) && ThinkKira::english() != !strcmp(cmd + 5, "en"))
            ThinkKira::setEnglish(!strcmp(cmd + 5, "en"));
        reply(ThinkKira::english() ? "lg|en" : "lg|de");
    }
    // bl: Neustart-Protokoll → b|zeile … b|end (neueste zuerst)
    else if (!strcmp(cmd, "bl")) {
        std::string t = diagLog();
        size_t pos = 0;
        while (pos < t.size()) {
            size_t e = t.find('\n', pos);
            if (e == std::string::npos)
                e = t.size();
            if (e > pos)
                reply(("b|" + t.substr(pos, e - pos)).c_str());
            pos = e + 1;
        }
        reply("b|end");
    }
    // sos|countdown|wiederholung|kanal|text → O|…
    else if (!strncmp(cmd, "sos|", 4)) {
        char *f[4] = {nullptr};
        char *p = cmd + 4;
        for (int i = 0; i < 4 && p; i++) {
            f[i] = p;
            p = i < 3 ? strchr(p, '|') : nullptr;
            if (p)
                *p++ = 0;
        }
        if (!f[3] || !setSos(atoi(f[0]), atoi(f[1]), atoi(f[2]), f[3]))
            reply("err|SOS: ungültige Werte (Countdown 0–30 s, Wiederholung 30–3600 s, Kanal 0–7, Text ohne |)");
        else
            saveSettings();
        sendSos();
    } else if (!strncmp(cmd, "sosx|", 5)) {
        // SOS-Art (ab 0.8.8): sosx|art(0 = aktuelles Funknetz, 2 = eigene)|funk(0/1) → O|… Ox|… Ou|…
        Settings &s = settings();
        const char *m = strchr(cmd + 5, '|');
        s.sosMode = atoi(cmd + 5) == 2 ? 2 : 0;
        s.sosMesh = !m || atoi(m + 1) != 0;
        saveSettings();
        sendSos();
    } else if (!strncmp(cmd, "sosu|", 5)) {
        // SOS-Webhook (ab 0.8.8): sosu|nr(1–3)|adresse (leer = löschen); einzeln, weil drei Adressen nicht in ein Paket passen
        Settings &s = settings();
        int n = atoi(cmd + 5);
        const char *u = strchr(cmd + 5, '|');
        u = u ? u + 1 : "";
        char *dst = n == 1 ? s.sosUrl1 : n == 2 ? s.sosUrl2 : n == 3 ? s.sosUrl3 : nullptr;
        if (!dst || strlen(u) >= sizeof(s.sosUrl1) || (u[0] && strncmp(u, "http://", 7) && strncmp(u, "https://", 8)))
            reply("err|SOS: Adresse ungültig (muss mit http:// oder https:// beginnen)");
        else {
            strcpy(dst, u);
            saveSettings();
        }
        sendSos();
    }
    // Anzeige: ss|schoner(0–4)|stil(0–5)|auffrischen(0–3)|text → Z|…
    else if (!strncmp(cmd, "ss|", 3)) {
        // ss|wartezeit|stil|auffrischen|text[|logo] – logo (ab 0.7.2): Zusatz 0–3, +16 = hell auf dunkel
        char *f[5] = {nullptr};
        char *p = cmd + 3;
        for (int i = 0; i < 5 && p; i++) {
            f[i] = p;
            p = strchr(p, '|');
            if (p)
                *p++ = 0;
        }
        if (!f[3] || !setSaver(atoi(f[0]), atoi(f[1]), atoi(f[2]), f[3]))
            reply("err|Bildschirmschoner: ungültige Werte");
        else {
            if (f[4] && *f[4])
                settings().saverLogo = (uint8_t)(atoi(f[4]) & 0x13);
            saveSettings();
        }
        sendSaver();
    }
    // wifiloc / wifiloc|0|1: WLAN-Ortung ohne GPS (ab 0.8.14) → WL|an|status
    else if (!strcmp(cmd, "wifiloc") || !strncmp(cmd, "wifiloc|", 8)) {
        if (cmd[7] == '|') {
            settings().wifiLoc = atoi(cmd + 8) ? 1 : 0;
            saveSettings();
        }
        replyNow(("WL|" + std::to_string(settings().wifiLoc) + "|" + wifiLocStatus()).c_str());
    }
    // ap / ap|modus|name|passwort: WLAN-Zugangspunkt (SX) → AP|modus|name|status; leere Felder bleiben, Neustart bei Änderung
    else if (!strcmp(cmd, "ap") || !strncmp(cmd, "ap|", 3)) {
        if (cmd[2] == '|') {
            char *f[3] = {nullptr};
            char *p = cmd + 3;
            for (int i = 0; i < 3 && p; i++) {
                f[i] = p;
                p = i < 2 ? strchr(p, '|') : nullptr; // Passwort darf | nicht enthalten, Rest der Zeile
                if (p)
                    *p++ = 0;
            }
            std::string err;
            if (!setApMode((uint8_t)atoi(f[0]), f[1], f[2], err))
                reply(("err|WLAN-Zugangspunkt: " + err).c_str());
            else
                rebootAtMsec = millis() + 3000;
        }
        reply(("AP|" + std::to_string(settings().apMode) + "|" + apSsid() + "|" + apStatus()).c_str());
    }
    // led / led|an|maske|herzschlag: LED-Einstellungen (ab 0.8.26) → LD|an|maske|herzschlag
    // battnote / battnote|n: Hinweis „bitte abstecken“ (0 aus, 1 80 %, 2 90 %, 3 voll) → bn|n
    else if (!strcmp(cmd, "battnote") || !strncmp(cmd, "battnote|", 9)) {
        if (cmd[8] == '|') {
            settings().battNote = (uint8_t)(atoi(cmd + 9) % 4);
            saveSettings();
        }
        reply(("bn|" + std::to_string(settings().battNote)).c_str());
    }
    // mqtt / mqtt|maske: Auswahl für MQTT (KiraMqtt.h) → mq|maske|verbunden (0 nein, 1 direkt per WLAN, 2 über Programm/App)
    else if (!strcmp(cmd, "mqtt") || !strncmp(cmd, "mqtt|", 5)) {
        if (cmd[4] == '|') {
            settings().mqttMask = (uint16_t)(atoi(cmd + 5) & MQTT_ALL);
            saveSettings();
        }
        char b[24];
        snprintf(b, sizeof(b), "mq|%u|%u", (unsigned)settings().mqttMask, mqttState());
        reply(b);
    }
    else if (!strcmp(cmd, "led") || !strncmp(cmd, "led|", 4)) {
        if (cmd[3] == '|') {
            char *f[3] = {nullptr};
            char *p = cmd + 4;
            for (int i = 0; i < 3 && p; i++) {
                f[i] = p;
                p = strchr(p, '|');
                if (p)
                    *p++ = 0;
            }
            if (f[0] && *f[0])
                settings().leds = atoi(f[0]) != 0;
            if (f[1] && *f[1])
                settings().ledMask = (uint8_t)(atoi(f[1]) & 63);
            saveSettings();
            if (f[2] && *f[2]) {
                config.device.led_heartbeat_disabled = atoi(f[2]) == 0;
                nodeDB->saveToDisk(SEGMENT_CONFIG);
            }
            settings().uiRev++;
        }
        char b[32];
        snprintf(b, sizeof(b), "LD|%u|%u|%u", settings().leds ? 1u : 0u, (unsigned)settings().ledMask,
                 config.device.led_heartbeat_disabled ? 0u : 1u);
        replyNow(b);
    }
    // time|epoch: Uhrzeit vom Konfigurator (PC-Uhr), GPS-Zeit hat Vorrang
    else if (!strncmp(cmd, "time|", 5)) {
        if (getRTCQuality() < RTCQualityGPS)
            setClock(strtoul(cmd + 5, nullptr, 10));
    } else if (!strncmp(cmd, "mode|", 5)) {
        RadioMode want = !strcmp(cmd + 5, "kira") ? RADIO_KIRA : RADIO_MESHTASTIC;
        if (want != settings().radioMode) {
            settings().radioMode = want;
            saveSettings();
            LOG_INFO("[Kira] Funkmodus -> %s, Neustart", radioModeName(want));
            rebootAtMsec = millis() + 2000;
        }
        sendMode();
    } else if (!cliPort(cmd, false)) // „help“ geht auch ohne c|
        reply("err|unbekannter Befehl");
}

void cliSend(const char *text)
{
    if (kiraModule)
        kiraModule->reply(text);
}
void cliUpd(bool install, CliOut out)
{
    if (kiraModule)
        kiraModule->updConsole(install, out);
}
void cliFind(uint32_t seconds)
{
    findSecs = seconds;
    findCount++;
}

void KiraModule::handleRemote(const meshtastic_MeshPacket &mp, char *cmd)
{
#if CUSTOM_FEATURE_RADIO_STATS
    if (mp.transport_mechanism != meshtastic_MeshPacket_TransportMechanism_TRANSPORT_LORA)
        return;
    char out[64];
    if (!strncmp(cmd, "ping|", 5)) {
        // höchstens eine Antwort pro 2 s, damit niemand das Gerät zum Dauersenden bringt
        if (lastPongMs && millis() - lastPongMs < 2000)
            return;
        lastPongMs = millis();
        snprintf(out, sizeof(out), "pong|%lu|%d|%.1f", strtoul(cmd + 5, nullptr, 10), (int)mp.rx_rssi, mp.rx_snr);
        sendRadio(mp.from, out);
    } else if (!strncmp(cmd, "pong|", 5) && mp.to == nodeDB->getNodeNum()) {
        RangeResult r;
        char *p = cmd + 5;
        r.seq = strtoul(p, &p, 10);
        if (*p == '|')
            r.rssiThem = (int16_t)strtol(p + 1, &p, 10);
        if (*p == '|')
            r.snrThem = strtof(p + 1, &p);
        r.from = mp.from;
        r.rssiUs = (int16_t)mp.rx_rssi;
        r.snrUs = mp.rx_snr;
        r.atMs = millis();
        recordPong(r);
        LOG_INFO("[Kira] Pong %lu von !%08x: dort %d dBm / %.1f dB, hier %d dBm / %.1f dB", (unsigned long)r.seq, r.from,
                 r.rssiThem, r.snrThem, r.rssiUs, r.snrUs);
        if (pingFromClient) {
            snprintf(out, sizeof(out), "r|%lu|%08x|%d|%.1f|%d|%.1f|0", (unsigned long)r.seq, r.from, r.rssiThem, r.snrThem,
                     r.rssiUs, r.snrUs);
            reply(out);
        }
    }
#endif
}

bool KiraModule::sendPing()
{
#if CUSTOM_FEATURE_RADIO_STATS
    RadioStats &s = radioStats();
    char out[24];
    snprintf(out, sizeof(out), "ping|%lu", (unsigned long)++s.lastPingSeq);
    meshtastic_MeshPacket *p = allocDataPacket();
    if (!p)
        return false;
    p->to = NODENUM_BROADCAST;
    p->hop_limit = 0; // nur direkte Nachbarn = echte Reichweite
    p->want_ack = false;
    size_t len = strlen(out);
    memcpy(p->decoded.payload.bytes, out, len);
    p->decoded.payload.size = len;
    service->sendToMesh(p, RX_SRC_LOCAL, false);
    s.pingsSent++;
    LOG_INFO("[Kira] Ping %lu gesendet", (unsigned long)s.lastPingSeq);
    return true;
#else
    return false;
#endif
}

void KiraModule::sendRadio(uint32_t to, const char *text)
{
    meshtastic_MeshPacket *p = allocDataPacket();
    if (!p)
        return;
    p->to = to;
    p->hop_limit = 0;
    p->want_ack = false;
    size_t len = strlen(text);
    memcpy(p->decoded.payload.bytes, text, len);
    p->decoded.payload.size = len;
    service->sendToMesh(p, RX_SRC_LOCAL, false);
}

// Antworten ans Handy/den Konfigurator laufen über eine Warteschlange: lange Listen (Menü, Wegpunkte, Track)
// würden sonst die kleine Meshtastic-Warteschlange zum Handy überlaufen lassen.
class KiraOutbox : public concurrency::OSThread
{
  public:
    KiraOutbox() : OSThread("KiraOutbox") {}
    std::deque<std::string> q;
    void push(const char *t)
    {
        if (q.size() < 400)
            q.emplace_back(t);
        else if (kiraModule)
            kiraModule->statDropped++;
        setIntervalFromNow(0);
    }

  protected:
    int32_t runOnce() override
    {
        // je Durchlauf 2 Antworten, dann 50 ms Pause: so kommt die Verbindung zum Handy hinterher.
        // Ist die Warteschlange zum Handy fast voll, warten statt Antworten wegzuwerfen.
        for (int i = 0; i < 2 && !q.empty() && kiraModule; i++) {
            if (service->toPhoneFree() <= 2)
                return 100;
            kiraModule->sendRaw(q.front().c_str());
            q.pop_front();
        }
        return q.empty() ? INT32_MAX : 50;
    }
};
static KiraOutbox *outbox = nullptr;

// ---------- Fern-Update per WLAN (z. B. von Jarvis) ----------
// "upd" -> Zustand, "upd|check" -> Update suchen, "upd|go" -> suchen und, wenn neuer, installieren,
// "upd|lan|<url>" -> sofort aus dem Heimnetz installieren (ThinkKira-Programm stellt die Datei bereit).
// Antwort: "u|<idle|checking|none|available|error|start|err>|<installiert>|<neueste>|<Fehler>"
class KiraUpdWatch : public concurrency::OSThread
{
  public:
    KiraUpdWatch() : OSThread("KiraUpdWatch") {}

  protected:
    int32_t runOnce() override { return kiraModule ? kiraModule->updTick() : INT32_MAX; }
};
static KiraUpdWatch *updWatch = nullptr;

static const char *updStateName(UpdState s)
{
    switch (s) {
    case UpdState::CHECKING:
        return "checking";
    case UpdState::NONE:
        return "none";
    case UpdState::AVAILABLE:
        return "available";
    case UpdState::ERROR:
        return "error";
    default:
        return "idle";
    }
}

void KiraModule::updReply(const char *state, const char *err)
{
    char out[200];
    snprintf(out, sizeof(out), "u|%s|%s|%s|%s", state, THINKKIRA_VERSION, updateInfo().latest.c_str(), err ? err : "");
    reply(out);
    if (updOut) { // aus der Textkonsole gefragt
        CliOut o = updOut;
        if (strcmp(state, "checking") != 0)
            updOut = nullptr;
        cliUpdate(o, state, err);
    }
}

void KiraModule::updConsole(bool install, CliOut out)
{
    updOut = out;
    updCommand(install ? "upd|go" : "upd|check");
}

void KiraModule::updStart(const char *url)
{
    std::string err;
    updWant = 0;
    if (!updateInstall(err, url)) {
        updReply("err", err.c_str());
        return;
    }
    updReply("start", "");
#if !defined(THINKKIRA_SX)
    rebootAtMsec = millis() + 4000; // Updater startet nach dem Neustart; Zeit, damit die Antwort noch rausgeht
#endif
}

void KiraModule::updCommand(const char *cmd)
{
    const char *arg = cmd[3] == '|' ? cmd + 4 : "";
    const UpdateInfo &u = updateInfo();
    bool go = !strcmp(arg, "go");
    if (!strncmp(arg, "lan|", 4)) { // Datei kommt vom ThinkKira-Programm im selben WLAN
        if (!updateLanUrlOk(arg + 4))
            updReply("err", "Adresse ungültig (nur http im Heimnetz)");
        else
            updStart(arg + 4);
        return;
    }
    if (!*arg) {
        updReply(updStateName(u.state), u.state == UpdState::ERROR ? u.error.c_str() : "");
        return;
    }
    if (strcmp(arg, "check") != 0 && !go) {
        updReply("err", "upd, upd|check oder upd|go");
        return;
    }
    if (go && u.state == UpdState::AVAILABLE) {
        updStart();
        return;
    }
    if (!updateCheckNow()) {
        updReply("err", "WLAN nicht verbunden");
        return;
    }
    updWant = go ? 2 : 1;
    updSince = millis();
    updReply("checking", "");
    if (!updWatch)
        updWatch = new KiraUpdWatch();
    updWatch->setIntervalFromNow(1000);
}

int32_t KiraModule::updTick()
{
    if (!updWant)
        return INT32_MAX;
    const UpdateInfo &u = updateInfo();
    if (u.state == UpdState::CHECKING && millis() - updSince < 60000)
        return 1000;
    if (updWant == 2 && u.state == UpdState::AVAILABLE) {
        updStart();
        return INT32_MAX;
    }
    updWant = 0;
    updReply(u.state == UpdState::CHECKING ? "error" : updStateName(u.state),
             u.state == UpdState::ERROR ? u.error.c_str() : u.state == UpdState::CHECKING ? "Zeitüberschreitung" : "");
    return INT32_MAX;
}

void KiraModule::reply(const char *text)
{
    if (!outbox)
        outbox = new KiraOutbox();
    outbox->push(text);
}

void KiraModule::replyNow(const char *text)
{
    // Warteschlange zum Handy (fast) voll: die Antwort nicht verlieren, sondern später senden
    if (service->toPhoneFree() <= 2) {
        statDeferred++;
        reply(text);
        return;
    }
    sendRaw(text);
}

bool KiraModule::sendRaw(const char *text)
{
    meshtastic_MeshPacket *p = allocDataPacket();
    if (!p) {
        statDropped++;
        return false;
    }
    p->from = nodeDB->getNodeNum();
    p->to = nodeDB->getNodeNum();
    size_t len = strlen(text);
    if (len > sizeof(p->decoded.payload.bytes))
        len = sizeof(p->decoded.payload.bytes);
    memcpy(p->decoded.payload.bytes, text, len);
    p->decoded.payload.size = len;
    service->sendToPhone(p);
    return true;
}

void KiraModule::sendMode()
{
    char out[48];
    snprintf(out, sizeof(out), "m|%s|%s", settings().radioMode == RADIO_KIRA ? "kira" : "meshtastic", THINKKIRA_VERSION);
    reply(out);
    // WLAN: W|an(0/1)|verbunden(0/1)|ip – für „Per WLAN verbinden“ im Konfigurator
#if HAS_WIFI
    bool on = config.network.wifi_enabled, up = on && WiFi.status() == WL_CONNECTED;
    snprintf(out, sizeof(out), "W|%d|%d|%s", on ? 1 : 0, up ? 1 : 0, up ? WiFi.localIP().toString().c_str() : "");
#else
    snprintf(out, sizeof(out), "W|0|0|");
#endif
    reply(out);
    sendSos();
    sendSaver();
    // Energie: E|profil (255 = eigene)|akku %|lädt
    // ab 0.8.13: |GPS in Ruhe (0 2 min, 1 5 min, 2 15 min, 3 immer an); ab 0.8.16: |Verbrauch 0,1 %/h (-1 unbekannt)
    snprintf(out, sizeof(out), "E|%u|%d|%d|%u|%d", (unsigned)currentProfile(), powerStatus ? ThinkKira::batteryShown() : -1,
             ThinkKira::onPower() ? 1 : 0, (unsigned)(settings().gpsRest % 4), ThinkKira::batteryRate10());
    reply(out);
    // Laufzeit und Grund des letzten Neustarts: B|grund|sekunden|freier Speicher (KB)
#ifdef ARCH_ESP32
    static const char *const REASONS[] = {"unbekannt", "Einschalten", "extern", "Software", "Absturz", "Watchdog (Interrupt)",
                                          "Watchdog (Task)", "Watchdog", "Tiefschlaf", "Spannungsabfall", "SDIO"};
    int rr = (int)esp_reset_reason();
    unsigned long fullN = 0, fastN = 0; // Bildwechsel (nur E-Ink, beim SX immer 0)
    snprintf(out, sizeof(out), "B|%s|%lu|%lu|%lu|%lu", rr >= 0 && rr < 11 ? REASONS[rr] : "unbekannt", (unsigned long)(millis() / 1000),
             (unsigned long)(ESP.getFreeHeap() / 1024), fullN, fastN);
    reply(out);
#endif
}

void KiraModule::sendSos()
{
    const Settings &s = settings();
    char out[96];
    snprintf(out, sizeof(out), "O|%u|%u|%u|%s", (unsigned)s.sosDelay, (unsigned)s.sosRepeat, (unsigned)s.sosChannel, s.sosText);
    reply(out);
    snprintf(out, sizeof(out), "Ox|%u|%u", (unsigned)s.sosMode, (unsigned)s.sosMesh);
    reply(out);
    const char *urls[3] = {s.sosUrl1, s.sosUrl2, s.sosUrl3};
    for (int i = 0; i < 3; i++)
        reply((std::string("Ou|") + std::to_string(i + 1) + "|" + urls[i]).c_str());
}

void KiraModule::sendSaver()
{
    const Settings &s = settings();
    char out[120];
    // Z|wartezeit|stil|auffrischen|bild|text|logo (logo ab 0.7.2; text enthält nie „|“)
    snprintf(out, sizeof(out), "Z|%u|%u|%u|%d|%s|%u", (unsigned)s.saver, (unsigned)s.saverStyle, (unsigned)s.refresh, 0,
             s.saverText, (unsigned)s.saverLogo);
    reply(out);
}

void KiraModule::sendInfo()
{
    SystemInfo i;
    collectSystemInfo(i);
    char out[200];
    snprintf(out, sizeof(out), "i|%s|%s|%lu|%lu|%lu|%lu|%lu|%u|%lu|%lu|%d|%d|%d", THINKKIRA_VERSION, i.gpsV2 ? "v2" : "v1",
             (unsigned long)(i.flashPhysical / 1024), (unsigned long)(i.flashConfigured / 1024), (unsigned long)(i.appUsed / 1024),
             (unsigned long)(i.appSlot / 1024), (unsigned long)(i.fsUsed / 1024), (unsigned)i.psramEfuseMB,
             (unsigned long)(i.psramUsable / 1024), (unsigned long)(i.heapFree / 1024),
             powerStatus ? (int)ThinkKira::batteryShown() : -1, powerStatus ? powerStatus->getBatteryVoltageMv() : -1,
             ThinkKira::onPower() ? 1 : 0);
    reply(out);
    snprintf(out, sizeof(out), "f|%lu", (unsigned long)(i.fsTotal / 1024));
    reply(out);
}

void KiraModule::sendStats()
{
    char out[80];
    RadioCounters c = radioCounters();
    RadioStats &s = radioStats();
    snprintf(out, sizeof(out), "s|%lu|%lu|%lu|%lu|%lu|%lu", (unsigned long)c.rxGood, (unsigned long)c.rxBad,
             (unsigned long)c.txGood, (unsigned long)c.txRelay, (unsigned long)s.pingsSent, (unsigned long)s.pongsReceived);
    reply(out);
    uint32_t now = millis();
    for (const HeardPacket &h : s.heard) {
        if (!h.atMs)
            break;
        snprintf(out, sizeof(out), "h|%08x|%d|%.1f|%lu", h.from, h.rssi, h.snr, (unsigned long)((now - h.atMs) / 1000));
        reply(out);
    }
    for (const RangeResult &r : s.range) {
        if (!r.atMs)
            break;
        snprintf(out, sizeof(out), "r|%lu|%08x|%d|%.1f|%d|%.1f|%lu", (unsigned long)r.seq, r.from, r.rssiThem, r.snrThem,
                 r.rssiUs, r.snrUs, (unsigned long)((now - r.atMs) / 1000));
        reply(out);
    }
    reply("s|end");
}

void KiraModule::wifiScan()
{
#if HAS_WIFI && CUSTOM_FEATURE_WIFI_SCAN
    bool wasOff = WiFi.getMode() == WIFI_OFF;
    if (wasOff)
        WiFi.mode(WIFI_STA);
    // Aktive Suche, 120 ms je Kanal (ca. 1,6 s), versteckte Netze nicht anzeigen.
    int count = WiFi.scanNetworks(false, false, false, 120);
    char line[64];
    int sent = 0;
    for (int i = 0; i < count && sent < 15; i++) {
        String ssid = WiFi.SSID(i);
        if (ssid.length() == 0)
            continue;
        snprintf(line, sizeof(line), "w|%d|%d|%s", (int)WiFi.RSSI(i), WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? 1 : 0,
                 ssid.c_str());
        reply(line);
        sent++;
    }
    WiFi.scanDelete();
    if (wasOff && !config.network.wifi_enabled)
        WiFi.mode(WIFI_OFF);
    snprintf(line, sizeof(line), "w|end|%d", sent);
    reply(line);
    LOG_INFO("[Kira] WLAN-Suche: %d Netze", sent);
#else
    reply("w|end|-1");
#endif
}

// Alter Standardname „Meshtastic abcd“ → „ThinkKira abcd“ (Kennung bleibt). Einmal nach dem Start.
void renameDefaultOwner()
{
    static bool done = false;
    if (done || !nodeDB || !service || !nodeInfoModule)
        return;
    done = true;
    char old[40];
    snprintf(old, sizeof(old), "Meshtastic %04x", nodeDB->getNodeNum() & 0x0ffff);
    if (strcmp(owner.long_name, old) != 0)
        return;
    snprintf(owner.long_name, sizeof(owner.long_name), "ThinkKira %04x", nodeDB->getNodeNum() & 0x0ffff);
    service->reloadOwner(true);
    nodeDB->saveToDisk(SEGMENT_DEVICESTATE | SEGMENT_NODEDATABASE);
    LOG_INFO("[Kira] Gerätename -> %s", owner.long_name);
}

void setupModule()
{
    settings(); // früh laden (Funkmodus)
    // Knotenliste bei jedem Start leeren (Sven, ab 0.8.8): sie gilt dann nur für das aktuelle Funknetz
    // (Meshtastic oder Kira-Funk, Wechsel nur mit Neustart). Favoriten bleiben. Nachrichten liegen ohnehin nur im RAM.
    if (nodeDB && nodeDB->getNumMeshNodes() > 1) {
        nodeDB->resetNodes(true);
        nodeDB->saveToDisk(SEGMENT_NODEDATABASE);
    }
    kiraModule = new KiraModule();
#if CUSTOM_FEATURE_RADIO_STATS
    new KiraStatsModule();
#endif
    kiraMessages = new KiraMessageModule();
#ifdef THINKKIRA_SX
    oledSetup(); // eigene OLED-Oberfläche wie 0.1.3
#endif
}

} // namespace ThinkKira
#endif
