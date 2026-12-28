// ThinkKira SX – eigene OLED-Oberfläche wie in 0.1.3, jetzt mit Daten aus dem Meshtastic-Stack.
// SPDX-License-Identifier: GPL-3.0-only
#if defined(THINKKIRA) && defined(THINKKIRA_SX)

#include "KiraOled.h"
#include "MeshService.h"
#include "NodeDB.h"
#include "PowerStatus.h"
#include "RadioInterface.h"
#include "RadioLibInterface.h"
#include "airtime.h"
#include "gps/RTC.h"
#include "concurrency/OSThread.h"
#include "configuration.h"
#include "custom/core/KiraMessages.h"
#include "custom/core/KiraModule.h"
#include "custom/core/KiraPower.h"
#include "custom/core/KiraRadio.h"
#include "custom/core/KiraSettings.h"
#include "custom/core/KiraUpdate.h"
#include "custom/core/KiraLang.h"
#include "custom/core/KiraLed.h"
#include "custom/core/KiraLive.h"
#include "custom/core/KiraWifi.h"
#include "PowerFSM.h"
#include "custom/features.h"
#include "mesh/Throttle.h"
#include "main.h"
#include "modules/NodeInfoModule.h"
#include <Arduino.h>
#include <Preferences.h>
#if HAS_WIFI
#include <WiFi.h>
#include <esp_wifi.h>
#endif
#include <SSD1306Wire.h>
#include <functional>
#include <string.h>
#include <string>
#include <vector>

namespace ThinkKira
{

// ---------------------------------------------------------------- Design (wie 0.1.3)

static constexpr int MAX_REPLIES = 10;
static constexpr int MAX_REPLY_LEN = 24;
struct Design {
    char order[6];  // Ziffern 0–4 (0 Start, 1 Nachrichten, 2 Knoten, 3 Status, 4 Einstellungen)
    char pages[6];  // eingeschaltete Seiten (Status immer an)
    // Start: n Name, k Knoten, m Nachrichten, l letzte Nachricht, s Signal, b Akku, u Laufzeit, h Hinweis,
    //        c Uhrzeit (groß), w WLAN, f Funkmodus, r Rolle (ab 0.4.0)
    char start[13];
    char bar[8];    // p Akku-%, i Akku-Symbol, k Knoten, m Nachrichten, c Uhrzeit, w WLAN, f Funkmodus
    char replies[MAX_REPLIES][MAX_REPLY_LEN + 1];
    uint8_t nReplies;
};
static Design design;
static const char *DEFAULT_DESIGN =
    "D|01234|01234|cnkmh|ipck|OK;Ja;Nein;Bin unterwegs;Komme gleich;Alles gut;Ruf mich an;Brauche Hilfe";
static void designChanged();

static bool validSet(const char *s, const char *allowed, size_t maxLen)
{
    size_t n = strlen(s);
    if (n > maxLen)
        return false;
    for (size_t i = 0; i < n; i++) {
        if (!strchr(allowed, s[i]))
            return false;
        for (size_t k = 0; k < i; k++)
            if (s[k] == s[i])
                return false; // doppelt
    }
    return true;
}

static bool parseDesign(const char *line, bool persist)
{
    if (strncmp(line, "D|", 2))
        return false;
    char buf[400];
    strncpy(buf, line + 2, sizeof(buf) - 1);
    buf[sizeof(buf) - 1] = 0;
    char *f[5] = {0};
    char *p = buf;
    for (int i = 0; i < 5; i++) {
        f[i] = p;
        if (i < 4) {
            char *bar = strchr(p, '|');
            if (!bar)
                return false;
            *bar = 0;
            p = bar + 1;
        }
    }
    Design d{};
    bool old = strlen(f[0]) == 4; // Design von vor 0.4.0: Einstellungen hinten anhängen und einschalten
    if (old ? !validSet(f[0], "0123", 4) : (strlen(f[0]) != 5 || !validSet(f[0], "01234", 5)))
        return false;
    if (!validSet(f[1], "01234", 5))
        return false;
    if (!validSet(f[2], "nkmlsbuhcwfr", 12) || !validSet(f[3], "pikmcwf", 7))
        return false;
    strcpy(d.order, f[0]);
    strcpy(d.pages, f[1]);
    if (old) {
        strcat(d.order, "4");
        strcat(d.pages, "4");
    }
    if (!strchr(d.pages, '3'))
        strcat(d.pages, "3"); // Status immer an
    strcpy(d.start, f[2]);
    strcpy(d.bar, f[3]);
    char *r = f[4];
    while (r && *r && d.nReplies < MAX_REPLIES) {
        char *semi = strchr(r, ';');
        if (semi)
            *semi = 0;
        size_t n = strlen(r);
        if (n > MAX_REPLY_LEN)
            return false;
        if (n)
            strcpy(d.replies[d.nReplies++], r);
        r = semi ? semi + 1 : nullptr;
    }
    design = d;
    if (persist) {
        char out[400];
        oledDesignLine(out, sizeof(out));
        Preferences prefs;
        prefs.begin("kirasx", false);
        prefs.putString("design", out);
        prefs.end();
    }
    return true;
}

void oledDesignLine(char *out, size_t n)
{
    int w = snprintf(out, n, "D|%s|%s|%s|%s|", design.order, design.pages, design.start, design.bar);
    for (int i = 0; i < design.nReplies && w < (int)n; i++)
        w += snprintf(out + w, n - w, "%s%s", i ? ";" : "", design.replies[i]);
}

bool oledSetDesign(const char *line)
{
    if (!parseDesign(line, true))
        return false;
    designChanged();
    return true;
}

void oledResetDesign()
{
    parseDesign(DEFAULT_DESIGN, false);
    Preferences prefs;
    prefs.begin("kirasx", false);
    prefs.remove("design");
    prefs.end();
    designChanged();
}

static void loadDesign()
{
    Preferences prefs;
    prefs.begin("kirasx", true);
    String d = prefs.getString("design", DEFAULT_DESIGN);
    prefs.end();
    if (!parseDesign(d.c_str(), false))
        parseDesign(DEFAULT_DESIGN, false);
}

// ---------------------------------------------------------------- Daten aus Meshtastic

static const char *myName()
{
    return owner.long_name[0] ? owner.long_name : "ThinkKira SX";
}

static const char *nameOf(uint32_t num)
{
    static char b[12];
    meshtastic_NodeInfoLite *n = nodeDB ? nodeDB->getMeshNode(num) : nullptr;
    if (n && nodeInfoLiteHasUser(n) && n->long_name[0])
        return n->long_name;
    snprintf(b, sizeof(b), tr("!%08lx").c_str(), (unsigned long)num);
    return b;
}

static int msgCount()
{
    return kiraMessages ? kiraMessages->count() : 0;
}

static int nodeCount() // ohne uns selbst
{
    return nodeDB && nodeDB->getNumMeshNodes() > 1 ? (int)nodeDB->getNumMeshNodes() - 1 : 0;
}

static meshtastic_NodeInfoLite *nodeAt(int i) // 0 = zuletzt gehört (ohne uns)
{
    return nodeDB ? nodeDB->getMeshNodeByIndex(i + 1) : nullptr;
}

static float batteryVolts()
{
    return powerStatus ? powerStatus->getBatteryVoltageMv() / 1000.0f : 0;
}

// Rolle wie im Konfigurator: Repeater (Meshtastic ROUTER/REPEATER), Gateway (WLAN an), sonst Handgerät
static const char *roleName()
{
    auto r = config.device.role;
    if (r == meshtastic_Config_DeviceConfig_Role_ROUTER || r == meshtastic_Config_DeviceConfig_Role_REPEATER ||
        r == meshtastic_Config_DeviceConfig_Role_ROUTER_LATE)
        return "Repeater";
    if (config.network.wifi_enabled)
        return "Gateway";
    return "Handgerät";
}

static bool clockText(char *b, size_t n) // false = Uhrzeit noch unbekannt
{
    uint32_t t = getValidTime(RTCQualityDevice, true);
    if (!t) {
        snprintf(b, n, "--:--");
        return false;
    }
    snprintf(b, n, "%02lu:%02lu", (unsigned long)((t / 3600) % 24), (unsigned long)((t / 60) % 60));
    return true;
}

static bool wifiUp()
{
#if HAS_WIFI
    return config.network.wifi_enabled && WiFi.status() == WL_CONNECTED;
#else
    return false;
#endif
}

static void wifiText(char *b, size_t n)
{
    if (settings().apMode == AP_ONLY)
        snprintf(b, n, tr("AP: %s").c_str(), apSsid().c_str());
    else if (settings().apMode == AP_EXPANDER)
        snprintf(b, n, tr("Expander: %s").c_str(), wifiUp() ? config.network.wifi_ssid : tr("sucht").c_str());
    else if (!config.network.wifi_enabled)
        snprintf(b, n, "%s", tr("WLAN: aus").c_str());
    else if (!config.network.wifi_ssid[0])
        snprintf(b, n, "%s", tr("WLAN: kein Netz eingetragen").c_str());
    else if (wifiUp())
        snprintf(b, n, tr("WLAN: %s").c_str(), config.network.wifi_ssid);
    else
        snprintf(b, n, tr("WLAN: sucht %s").c_str(), config.network.wifi_ssid);
}

static bool sendPing()
{
    return nodeInfoModule && nodeInfoModule->sendOurNodeInfo(NODENUM_BROADCAST, true, 0, true);
}

static bool sendText(const char *t)
{
    return kiraMessages && kiraMessages->send(t, NODENUM_BROADCAST, 0);
}

// ---------------------------------------------------------------- Oberfläche

enum Page { P_START, P_MSGS, P_NODES, P_STATUS, P_SET, P_COUNT };
static int seq[P_COUNT];
static int nSeq = 0;
static void buildSeq()
{
    nSeq = 0;
    for (const char *o = design.order; *o; o++)
        if (strchr(design.pages, *o))
            seq[nSeq++] = *o - '0';
    if (!nSeq)
        seq[nSeq++] = P_STATUS;
}
static bool pageOn(int p)
{
    for (int i = 0; i < nSeq; i++)
        if (seq[i] == p)
            return true;
    return false;
}

static SSD1306Wire *display = nullptr;
static int page = -1;
static bool screenOn = true;
static uint32_t lastInput = 0;
static uint32_t lastDraw = 0;
static uint32_t lastMsgAt = 0;
// Menüs wie beim M5: lang = öffnen/auswählen, kurz = nächster Eintrag, doppelt = eine Ebene zurück
struct MenuItem {
    std::string label;
    std::function<void()> act;
};
struct Menu {
    std::string title;
    std::vector<MenuItem> items;
    int sel = 0;
    bool raw = false; // Einträge sind Nutzertext (Nachrichten, Namen): nicht übersetzen
};
static std::vector<Menu> menus;
static uint32_t checkingSince = 0; // „Update suchen“ gedrückt: Ergebnis kurz anzeigen
static char toast[112] = "";
static uint32_t toastUntil = 0;
static uint32_t holdMs = 0;
static int scroll = 0;

static void designChanged()
{
    buildSeq();
    if (!pageOn(page))
        page = seq[0];
    menus.clear();
    lastDraw = 0;
}

static uint32_t screenOffMs()
{
    uint32_t s = config.display.screen_on_secs ? config.display.screen_on_secs : 60;
    return s >= 0x7fffffffUL / 1000 ? 0 : s * 1000UL; // sehr groß = nie aus
}

static bool saverOn = false; // Bildschirmschoner (Uhr, gedimmt) statt schwarz
static void wake()
{
    lastInput = millis();
    if (saverOn && display) {
        saverOn = false;
        display->setContrast(0xCF);
    }
    if (!screenOn && display) {
        display->displayOn();
        screenOn = true;
    }
}

static void message(const char *text, uint32_t ms = 1500)
{
    std::string t = tr(text);
    text = t.c_str();
    strncpy(toast, text, sizeof(toast) - 1);
    toast[sizeof(toast) - 1] = 0;
    toastUntil = millis() + ms;
    wake();
    lastDraw = 0;
}

static void age(char *out, size_t n, uint32_t s)
{
    if (s < 60)
        snprintf(out, n, "%lus", (unsigned long)s);
    else if (s < 3600)
        snprintf(out, n, "%lum", (unsigned long)(s / 60));
    else if (s < 86400)
        snprintf(out, n, "%luh", (unsigned long)(s / 3600));
    else
        snprintf(out, n, "%lud", (unsigned long)(s / 86400));
}

static void statusBar(const char *titleDe)
{
    std::string titleTr = tr(titleDe);
    const char *title = titleTr.c_str();
    SSD1306Wire &d = *display;
    d.setFont(ArialMT_Plain_10);
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    d.drawString(0, 0, title);
    const char *bar = design.bar;
    int x = 128;
    int p = batteryPercent();
    char b[12];
    d.setTextAlignment(TEXT_ALIGN_RIGHT);
    if (strchr(bar, 'i')) { // Akku-Symbol
        d.drawRect(x - 18, 2, 15, 8);
        d.fillRect(x - 3, 4, 2, 4);
        if (p > 0)
            d.fillRect(x - 16, 4, (p * 11) / 100 + 1, 4);
        x -= 20;
    }
    int titleEnd = d.getStringWidth(title) + 4;
    const char order[] = {'c', 'p', 'm', 'k', 'w', 'f'};
    for (char c : order) {
        if (!strchr(bar, c))
            continue;
        if (c == 'p') {
            if (p < 0)
                snprintf(b, sizeof(b), tr("USB").c_str());
            else
                snprintf(b, sizeof(b), tr("%d%%").c_str(), p);
        } else if (c == 'm') {
            snprintf(b, sizeof(b), tr("N%d").c_str(), msgCount());
        } else if (c == 'k') {
            snprintf(b, sizeof(b), tr("K%d").c_str(), nodeCount());
        } else if (c == 'c') {
            if (!clockText(b, sizeof(b)))
                continue; // ohne Uhrzeit nichts zeigen
        } else if (c == 'w') {
            if (!config.network.wifi_enabled)
                continue;
            snprintf(b, sizeof(b), wifiUp() ? "W" : "w?");
        } else {
            snprintf(b, sizeof(b), settings().radioMode == RADIO_KIRA ? "Kira" : "Mesh");
        }
        int w = d.getStringWidth(b);
        if (x - w < titleEnd)
            break;
        d.drawString(x, 0, b);
        x -= w + 4;
    }
    d.drawHorizontalLine(0, 12, 128);
    for (int i = 0; i < nSeq; i++) { // Seitenpunkte
        int px = 64 - nSeq * 4 + i * 8 + 4;
        if (seq[i] == page)
            d.fillCircle(px, 62, 1);
        else
            d.setPixel(px, 62);
    }
}

static void drawStart()
{
    SSD1306Wire &d = *display;
    statusBar("ThinkKira SX");
    d.setTextAlignment(TEXT_ALIGN_CENTER);
    int y = 14;
    char l[80];
    for (const char *w = design.start; *w && y < 54; w++) {
        d.setFont(ArialMT_Plain_10);
        l[0] = 0;
        switch (*w) {
        case 'n':
            d.setFont(ArialMT_Plain_16);
            d.drawString(64, y, myName());
            y += 18;
            continue;
        case 'k':
            snprintf(l, sizeof(l), tr("Knoten: %d").c_str(), nodeCount());
            break;
        case 'm':
            snprintf(l, sizeof(l), tr("Nachrichten: %d").c_str(), msgCount());
            break;
        case 'l':
            if (msgCount()) {
                const KiraMessage &m = kiraMessages->get(0);
                snprintf(l, sizeof(l), tr("%s: %s").c_str(), m.outgoing ? tr("Ich").c_str() : nameOf(m.from), m.text);
            } else
                snprintf(l, sizeof(l), tr("keine Nachricht").c_str());
            break;
        case 's': {
            const HeardPacket &h = radioStats().heard[0];
            if (h.atMs)
                snprintf(l, sizeof(l), tr("%s %d dBm").c_str(), nameOf(h.from), h.rssi);
            else
                snprintf(l, sizeof(l), tr("noch kein Signal").c_str());
            break;
        }
        case 'b':
            if (batteryPercent() < 0)
                snprintf(l, sizeof(l), tr("Akku: keiner (USB)").c_str());
            else
                snprintf(l, sizeof(l), tr("Akku: %.2f V  %d%%").c_str(), batteryVolts(), batteryPercent());
            break;
        case 'u': {
            uint32_t up = millis() / 60000;
            snprintf(l, sizeof(l), tr("Laufzeit: %luh%02lum").c_str(), (unsigned long)(up / 60), (unsigned long)(up % 60));
            break;
        }
        case 'h':
            snprintf(l, sizeof(l), tr("lang = Menü, doppelt = zurück").c_str());
            break;
        case 'c':
            d.setFont(ArialMT_Plain_16);
            clockText(l, sizeof(l));
            d.drawString(64, y, l);
            y += 18;
            continue;
        case 'w':
            wifiText(l, sizeof(l));
            break;
        case 'f':
            snprintf(l, sizeof(l), tr("Funk: %s").c_str(), tr(radioModeName(settings().radioMode)).c_str());
            break;
        case 'r':
            snprintf(l, sizeof(l), tr("Rolle: %s").c_str(), tr(roleName()).c_str());
            break;
        }
        if (l[0]) {
            d.drawString(64, y, l);
            y += 12;
        }
    }
}

static void drawMsgs()
{
    SSD1306Wire &d = *display;
    statusBar("Nachrichten");
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    if (msgCount() == 0) {
        d.drawString(0, 16, tr("Noch keine Nachrichten.").c_str());
        d.drawString(0, 34, tr("lang = Menü (Antworten)").c_str());
        return;
    }
    int y = 13; // neueste Nachricht groß, darunter ältere
    for (int i = 0; i < msgCount() && y < 52; i++) {
        const KiraMessage &m = kiraMessages->get(i);
        char head[48], a[8];
        age(a, sizeof(a), (millis() - m.atMs) / 1000);
        bool priv = m.to != NODENUM_BROADCAST;
        if (m.outgoing)
            snprintf(head, sizeof(head), tr(priv ? "Ich an %s (%s)" : "Ich (%s)").c_str(), priv ? nameOf(m.to) : a, a);
        else
            snprintf(head, sizeof(head), tr(priv ? "%s privat (%s)" : "%s (%s)").c_str(), nameOf(m.from), a);
        d.drawString(0, y, head);
        y += 10;
        if (i == 0) {
            d.drawStringMaxWidth(0, y, 128, m.text);
            uint16_t w = d.getStringWidth(m.text); // Zeilen grob schätzen
            y += 10 * (1 + w / 128);
        } else {
            d.drawString(6, y, m.text);
            y += 10;
        }
    }
}

static void drawNodes()
{
    SSD1306Wire &d = *display;
    statusBar("Knoten");
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    int n = nodeCount();
    if (n == 0) {
        d.drawString(0, 16, tr("Noch niemand gehört.").c_str());
        return;
    }
    if (scroll > n - 1)
        scroll = 0;
    for (int i = 0; i < 4 && scroll + i < n; i++) {
        meshtastic_NodeInfoLite *k = nodeAt(scroll + i);
        if (!k)
            break;
        char a[8], r[20];
        age(a, sizeof(a), sinceLastSeen(k));
        if (k->has_hops_away && k->hops_away > 0)
            snprintf(r, sizeof(r), tr("%uH %s").c_str(), (unsigned)k->hops_away, a);
        else
            snprintf(r, sizeof(r), tr("%.0fdB %s").c_str(), k->snr, a);
        int y = 13 + i * 12;
        d.setTextAlignment(TEXT_ALIGN_LEFT);
        char nm[32];
        snprintf(nm, sizeof(nm), tr("%s%s").c_str(), nodeInfoLiteIsFavorite(k) ? "*" : "", nameOf(k->num));
        d.drawString(0, y, nm);
        d.setTextAlignment(TEXT_ALIGN_RIGHT);
        d.drawString(128, y, r);
    }
}

static void drawStatus()
{
    SSD1306Wire &d = *display;
    char title[24];
    snprintf(title, sizeof(title), tr("Status: %s").c_str(), tr(roleName()).c_str());
    statusBar(title);
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    char l[64];
    snprintf(l, sizeof(l), tr("v%s  %s").c_str(), THINKKIRA_VERSION, tr(radioModeName(settings().radioMode)).c_str());
    d.drawString(0, 13, l);
    float mhz = RadioLibInterface::instance ? RadioLibInterface::instance->getFreq() : 0;
    snprintf(l, sizeof(l), tr("%.3f MHz  %d dBm").c_str(), mhz, (int)config.lora.tx_power);
    d.drawString(0, 24, l);
    RadioCounters c = radioCounters();
    snprintf(l, sizeof(l), tr("Duty %.1f%%  TX %lu RX %lu").c_str(), airTime ? airTime->utilizationTXPercent() : 0.0f,
             (unsigned long)c.txGood, (unsigned long)c.rxGood);
    d.drawString(0, 35, l);
    uint32_t up = millis() / 60000;
    snprintf(l, sizeof(l), tr("Akku %.2f V  Lauf %luh%02lum").c_str(), batteryVolts(), (unsigned long)(up / 60),
             (unsigned long)(up % 60));
    d.drawString(0, 46, l);
}

static void drawMenu()
{
    SSD1306Wire &d = *display;
    Menu &m = menus.back();
    statusBar(m.title.c_str());
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    int n = (int)m.items.size();
    int first = m.sel > 3 ? m.sel - 3 : 0;
    for (int i = 0; i < 4 && first + i < n; i++) {
        int idx = first + i;
        int y = 14 + i * 11;
        const std::string &lab = m.items[idx].label;
        // „« Zurück“ und feste Texte übersetzen; Nachrichten, Namen und Antworten bleiben wie sie sind
        std::string shown = (m.raw && lab != "« Zurück") ? lab : tr(lab.c_str());
        if (idx == m.sel) {
            d.fillRect(0, y, 128, 11);
            d.setColor(BLACK);
            d.drawString(2, y - 1, shown.c_str());
            d.setColor(WHITE);
        } else {
            d.drawString(2, y - 1, shown.c_str());
        }
    }
}

static void closeMenus()
{
    menus.clear();
    lastDraw = 0;
}

static void pushMenu(Menu m)
{
    m.items.push_back({"« Zurück", []() {
                           if (!menus.empty())
                               menus.pop_back();
                       }});
    menus.push_back(m);
    lastDraw = 0;
}

static void replyMenu(uint32_t to, const std::string &title)
{
    Menu m;
    m.title = title;
    m.raw = true;
    for (int i = 0; i < design.nReplies; i++) {
        std::string t = design.replies[i];
        m.items.push_back({t, [t, to]() {
                               closeMenus();
                               bool ok = kiraMessages && kiraMessages->send(t.c_str(), to, 0);
                               message(ok ? "Gesendet" : "Senden geht nicht");
                           }});
    }
    pushMenu(m);
}

static void switchRadio()
{
    RadioMode want = settings().radioMode == RADIO_KIRA ? RADIO_MESHTASTIC : RADIO_KIRA;
    settings().radioMode = want;
    saveSettings();
    closeMenus();
    message(want == RADIO_KIRA ? "Kira-Funk, Neustart" : "Meshtastic, Neustart", 3000);
    rebootAtMsec = millis() + 2500;
}

// ---------------------------------------------------------------- SOS (wie M5, ohne GPS)
enum SosState { SOS_OFF, SOS_COUNT, SOS_ACTIVE };
static SosState sos = SOS_OFF;
static uint32_t sosAt = 0, sosLastSend = 0;
static uint16_t sosCount = 0;
static const char *SOS_END = "SOS beendet - alles in Ordnung."; // Text wie M5 (andere Geräte erkennen ihn)

static void sendSos()
{
    const Settings &st = settings();
    char text[160];
    snprintf(text, sizeof(text), "%s - Position unbekannt (kein GPS)", st.sosText);
    bool mesh = st.sosMode != 2 || st.sosMesh;
    if (kiraMessages && mesh)
        kiraMessages->send(text, NODENUM_BROADCAST, st.sosChannel);
    if (st.sosMode == 2)
        sosWebhooks(st.sosText, true);
    sosLastSend = millis();
    sosCount++;
    LOG_INFO("[Kira] SOS gesendet (%u)", (unsigned)sosCount);
}

static void startSosCountdown()
{
    menus.clear();
    sos = SOS_COUNT;
    sosAt = millis();
    lastDraw = 0;
}

static void startSos()
{
    sos = SOS_ACTIVE;
    sosCount = 0;
    if (settings().liveUrl[0]) // Live-Link eingetragen: bei SOS Live an (wie M5)
        liveSos(true);
    sendSos();
    lastDraw = 0;
}

static void stopSos()
{
    bool wasActive = sos == SOS_ACTIVE;
    sos = SOS_OFF;
    const Settings &st = settings();
    if (wasActive) {
        if (kiraMessages && (st.sosMode != 2 || st.sosMesh))
            kiraMessages->send(SOS_END, NODENUM_BROADCAST, st.sosChannel);
        if (st.sosMode == 2)
            sosWebhooks(SOS_END, false);
        if (st.liveUrl[0])
            liveSos(false);
    }
    message(wasActive ? "SOS beendet" : "SOS abgebrochen", 2500);
}

static void drawSos()
{
    SSD1306Wire &d = *display;
    d.setTextAlignment(TEXT_ALIGN_CENTER);
    char l[48];
    if (sos == SOS_COUNT) {
        uint32_t left = settings().sosDelay * 1000UL > millis() - sosAt ? settings().sosDelay * 1000UL - (millis() - sosAt) : 0;
        d.setFont(ArialMT_Plain_16);
        snprintf(l, sizeof(l), tr("SOS in %lu s").c_str(), (unsigned long)((left + 999) / 1000));
        d.drawString(64, 8, l);
        d.setFont(ArialMT_Plain_10);
        d.drawString(64, 34, tr("Taste = abbrechen").c_str());
    } else {
        d.fillRect(0, 0, 128, 20);
        d.setColor(BLACK);
        d.setFont(ArialMT_Plain_16);
        d.drawString(64, 1, tr("SOS aktiv").c_str());
        d.setColor(WHITE);
        d.setFont(ArialMT_Plain_10);
        snprintf(l, sizeof(l), tr("gesendet: %u x, alle %u s").c_str(), (unsigned)sosCount, (unsigned)settings().sosRepeat);
        d.drawString(64, 26, l);
        d.drawString(64, 42, tr("lang drücken = beenden").c_str());
    }
}

// ---------------------------------------------------------------- WLAN-Signal (Platz für das Gerät suchen)
// Zeigt laufend die Signalstärke: zum Router (Normal, Gateway, Expander) oder zu den eigenen Geräten (Access Point).
static bool sigOn = false;
static constexpr int SIG_HIST = 60; // 30 s Verlauf, alle 0,5 s ein Wert
static int8_t sigHist[SIG_HIST];
static int sigN = 0, sigBest = -127;
static uint32_t sigLastSample = 0;

static bool sigToRouter() // false = Access Point: Signal der verbundenen Geräte
{
    return settings().apMode != AP_ONLY;
}

static int sigClients(int *weakest) // Access Point: Anzahl Geräte und schwächstes Signal
{
    *weakest = 0;
#if HAS_WIFI
    wifi_sta_list_t l;
    if (esp_wifi_ap_get_sta_list(&l) != ESP_OK)
        return 0;
    int w = 0;
    for (int i = 0; i < l.num; i++)
        if (!w || l.sta[i].rssi < w)
            w = l.sta[i].rssi;
    *weakest = w;
    return l.num;
#else
    return 0;
#endif
}

static int sigNow() // 0 = kein Wert
{
#if HAS_WIFI
    if (sigToRouter())
        return WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0;
    int w;
    return sigClients(&w) ? w : 0;
#else
    return 0;
#endif
}

static int sigAvg(int from, int count) // Mittel über count Werte, from = 0 ist der neueste
{
    int s = 0, k = 0;
    for (int i = from; i < from + count && i < sigN; i++, k++)
        s += sigHist[i];
    return k ? s / k : 0;
}

static void openSignal()
{
    closeMenus();
    sigOn = true;
    sigN = 0;
    sigBest = -127;
    sigLastSample = 0;
    lastDraw = 0;
}

static void sigSample()
{
    if (millis() - sigLastSample < 500)
        return;
    sigLastSample = millis();
    int r = sigNow();
    if (!r) {
        sigN = 0; // Verbindung weg: Verlauf neu
        return;
    }
    memmove(sigHist + 1, sigHist, (SIG_HIST - 1) * sizeof(sigHist[0]));
    sigHist[0] = (int8_t)r;
    if (sigN < SIG_HIST)
        sigN++;
    if (r > sigBest)
        sigBest = r;
}

// Bewertung und Tipp für den Platz. Expander: am besten auf halbem Weg, also mittleres Signal zum Router.
static const char *sigHint(int r)
{
    if (!sigToRouter()) {
        if (r >= -60)
            return "Sehr gut";
        if (r >= -70)
            return "Gut";
        if (r >= -78)
            return "Mittel: Gerät näher ran";
        return "Schwach: Gerät näher ran";
    }
    if (settings().apMode == AP_EXPANDER) {
        if (r >= -55)
            return "Stark: ruhig weiter weg";
        if (r >= -70)
            return "Ideal für den Expander";
        if (r >= -78)
            return "Etwas näher zum Router";
        return "Zu weit: näher zum Router";
    }
    if (r >= -55)
        return "Sehr gut";
    if (r >= -67)
        return "Gut: Platz passt";
    if (r >= -75)
        return "Mittel: näher zum Router";
    return "Schwach: näher zum Router";
}

static int sigBars(int r) // 0–4 Balken
{
    return r >= -55 ? 4 : r >= -67 ? 3 : r >= -75 ? 2 : r >= -85 ? 1 : 0;
}

static void drawSignal()
{
    SSD1306Wire &d = *display;
    char l[64];
    d.setFont(ArialMT_Plain_10);
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    d.drawString(0, 0, tr("WLAN-Signal").c_str());
    d.setTextAlignment(TEXT_ALIGN_RIGHT);
    d.drawString(128, 0, tr(settings().apMode == AP_ONLY ? "Access Point" : settings().apMode == AP_EXPANDER ? "Expander" : "Normal").c_str());
    d.drawHorizontalLine(0, 12, 128);
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    int clients = 0, weakest = 0;
    if (sigToRouter()) {
        if (!config.network.wifi_ssid[0])
            snprintf(l, sizeof(l), "%s", tr("Kein WLAN eingetragen").c_str());
        else
            snprintf(l, sizeof(l), tr("Router: %s").c_str(), config.network.wifi_ssid);
    } else {
        clients = sigClients(&weakest);
        if (clients == 1)
            snprintf(l, sizeof(l), "%s", tr("1 Gerät verbunden").c_str());
        else
            snprintf(l, sizeof(l), tr("%d Geräte, schwächstes:").c_str(), clients);
    }
    d.drawString(0, 13, l);
    if (!sigN) {
        d.setTextAlignment(TEXT_ALIGN_CENTER);
        d.drawString(64, 30, tr(sigToRouter() ? "Nicht verbunden" : "Kein Gerät verbunden").c_str());
        d.drawString(64, 50, tr("Taste = zurück").c_str());
        return;
    }
    int r = sigAvg(0, 3); // geglättet über 1,5 s
    d.setFont(ArialMT_Plain_16);
    snprintf(l, sizeof(l), "%d dBm", r);
    d.drawString(0, 24, l);
    int bars = sigBars(r);
    for (int i = 0; i < 4; i++) { // Balken rechts
        int h = 4 + i * 4, x = 104 + i * 6;
        if (i < bars)
            d.fillRect(x, 40 - h, 4, h);
        else
            d.drawRect(x, 40 - h, 4, h);
    }
    d.setFont(ArialMT_Plain_10);
    d.drawString(0, 41, tr(sigHint(r)).c_str());
    // Trend gegenüber vor 3 s und Bestwert: beim Herumtragen sieht man, wo es besser wird
    const char *trend = "";
    if (sigN >= 9) {
        int diff = r - sigAvg(6, 3);
        trend = diff >= 3 ? "besser" : diff <= -3 ? "schlechter" : "gleich";
    }
    snprintf(l, sizeof(l), tr("Bestwert %d  %s").c_str(), sigBest, tr(trend).c_str());
    d.drawString(0, 52, l);
}

// Text in Zeilen umbrechen, die aufs Display passen (für „Lesen“)
static std::vector<std::string> wrapText(const char *t, int maxW = 122)
{
    std::vector<std::string> out;
    std::string line, word;
    display->setFont(ArialMT_Plain_10);
    auto flushWord = [&]() {
        if (word.empty())
            return;
        std::string cand = line.empty() ? word : line + " " + word;
        if (display->getStringWidth(cand.c_str()) <= maxW) {
            line = cand;
        } else {
            if (!line.empty())
                out.push_back(line);
            line = word;
            while (display->getStringWidth(line.c_str()) > maxW && line.size() > 1) { // sehr langes Wort teilen
                size_t cut = line.size() - 1;
                while (cut > 1 && display->getStringWidth(line.substr(0, cut).c_str()) > maxW)
                    cut--;
                out.push_back(line.substr(0, cut));
                line = line.substr(cut);
            }
        }
        word.clear();
    };
    for (const char *p = t; *p; p++) {
        if (*p == ' ' || *p == '\n')
            flushWord();
        else
            word += *p;
    }
    flushWord();
    if (!line.empty())
        out.push_back(line);
    return out;
}

static void readOne(int i)
{
    const KiraMessage &k = kiraMessages->get(i);
    Menu r;
    r.title = k.outgoing ? tr("Ich") : std::string(nameOf(k.from));
    r.raw = true;
    for (auto &l : wrapText(k.text))
        r.items.push_back({l, []() {}});
    uint32_t to = k.outgoing ? k.to : (k.to == NODENUM_BROADCAST ? NODENUM_BROADCAST : k.from);
    std::string name = to == NODENUM_BROADCAST ? "alle" : nameOf(to);
    r.items.push_back({"Antworten", [to, name]() { replyMenu(to, "Nachricht an " + name); }});
    pushMenu(r);
}

static void readMenu()
{
    Menu m;
    m.title = "Lesen";
    m.raw = true;
    for (int i = 0; i < msgCount(); i++) {
        const KiraMessage &k = kiraMessages->get(i);
        std::string l = (k.outgoing ? tr("Ich") : std::string(nameOf(k.from))) + ": " + k.text;
        m.items.push_back({l, [i]() { readOne(i); }});
    }
    pushMenu(m);
}

static void setRole(int which) // 0 Handgerät, 1 Repeater, 2 Gateway
{
    config.device.role =
        which == 1 ? meshtastic_Config_DeviceConfig_Role_ROUTER : meshtastic_Config_DeviceConfig_Role_CLIENT;
    config.network.wifi_enabled = which == 2;
    nodeDB->saveToDisk(SEGMENT_CONFIG);
    closeMenus();
    if (which == 2 && !config.network.wifi_ssid[0])
        message("WLAN im Konfigurator eintragen. Neustart", 4000);
    else
        message("Neustart …", 3000);
    rebootAtMsec = millis() + 3000;
}

static void setSaving(bool on) // Sparen: Schlafmodus zwischen Funk und Tastendruck (Meshtastic „power saving“)
{
    config.power.is_power_saving = on;
    nodeDB->saveToDisk(SEGMENT_CONFIG);
    closeMenus();
    message("Neustart …", 3000);
    rebootAtMsec = millis() + 2000;
}

static void setScreen(uint32_t secs) // 0 = immer an
{
    config.display.screen_on_secs = secs ? secs : 31536000; // ein Jahr = nie aus
    nodeDB->saveToDisk(SEGMENT_CONFIG);
    closeMenus();
    message("Gespeichert");
}

static void addUpdateItem(Menu &m)
{
    const UpdateInfo &u = updateInfo();
    if (u.state == UpdState::AVAILABLE) {
        m.items.push_back({"Update auf v" + u.latest, []() {
                               closeMenus();
                               std::string err;
                               if (!updateInstall(err))
                                   message(err.c_str(), 2500);
                           }});
    } else {
        m.items.push_back({"Update suchen", []() {
                               closeMenus();
                               message(updateCheckNow() ? "Suche Update …" : "WLAN nicht verbunden", 2000);
                               checkingSince = millis();
                           }});
    }
}

static void openPageMenu()
{
    Menu m;
    if (page == P_MSGS) {
        m.title = "Nachrichten";
        if (msgCount())
            m.items.push_back({"Lesen", []() { readMenu(); }});
        for (int i = 0; i < msgCount(); i++) { // Antwort an den Absender der neuesten empfangenen Nachricht
            const KiraMessage &k = kiraMessages->get(i);
            if (!k.outgoing) {
                uint32_t from = k.from;
                std::string name = nameOf(from);
                m.items.push_back({"Antwort an " + name, [from, name]() { replyMenu(from, "Nachricht an " + name); }});
                break;
            }
        }
        m.items.push_back({"Antwort an alle", []() { replyMenu(NODENUM_BROADCAST, "An alle"); }});
        m.items.push_back({"Alle löschen", []() {
                               if (kiraMessages)
                                   kiraMessages->clear();
                               closeMenus();
                               message("Gelöscht");
                           }});
    } else if (page == P_NODES) {
        m.title = "Knoten wählen";
        m.raw = true;
        int n = nodeCount();
        for (int i = 0; i < n && i < 20; i++) {
            meshtastic_NodeInfoLite *k = nodeAt(i);
            if (!k)
                break;
            uint32_t num = k->num;
            std::string name = nameOf(num);
            m.items.push_back({name, [num, name]() {
                                   Menu s;
                                   s.title = name;
                                   s.items.push_back({"Nachricht senden", [num, name]() { replyMenu(num, "Nachricht an " + name); }});
                                   bool fav = nodeDB->isFavorite(num);
                                   s.items.push_back({fav ? "Favorit entfernen" : "Als Favorit", [num, fav]() {
                                                          nodeDB->set_favorite(!fav, num);
                                                          nodeDB->saveToDisk(SEGMENT_NODEDATABASE);
                                                          closeMenus();
                                                          message(fav ? "Kein Favorit mehr" : "Favorit (bleibt beim Neustart)");
                                                      }});
                                   pushMenu(s);
                               }});
        }
        if (m.items.empty()) {
            message("Noch niemand gehört");
            return;
        }
    } else if (page == P_STATUS) {
        m.title = "Status";
        if (radioStats().range[0].atMs)
            m.items.push_back({"Test-Ergebnisse", []() {
                                   Menu r;
                                   r.title = "Test-Ergebnisse";
                                   r.raw = true;
                                   for (const RangeResult &x : radioStats().range) {
                                       if (!x.atMs)
                                           break;
                                       char l[64];
                                       snprintf(l, sizeof(l), "%s %d/%d dBm", nameOf(x.from), x.rssiThem, x.rssiUs);
                                       r.items.push_back({l, []() {}});
                                   }
                                   pushMenu(r);
                               }});
        m.items.push_back({"Reichweitentest", []() {
                               closeMenus();
                               message(kiraModule && kiraModule->sendPing() ? "Test gesendet" : "Geht gerade nicht");
                           }});
        addUpdateItem(m);
        m.items.push_back({"Neustart", []() {
                               closeMenus();
                               message("Neustart …", 3000);
                               rebootAtMsec = millis() + 1500;
                           }});
    } else if (page == P_SET) {
        m.title = "Einstellungen";
        m.items.push_back({settings().radioMode == RADIO_KIRA ? "Funk: zu Meshtastic" : "Funk: zu Kira-Funk",
                           []() { switchRadio(); }});
        m.items.push_back({"Rolle wählen", []() {
                               Menu r;
                               r.title = "Rolle";
                               const char *now = roleName();
                               const char *names[] = {"Handgerät", "Repeater", "Gateway"};
                               for (int i = 0; i < 3; i++) {
                                   std::string l = std::string(strcmp(now, names[i]) ? "" : "* ") + names[i];
                                   if (i == 1)
                                       l += " / Basis";
                                   if (i == 2)
                                       l += " (WLAN)";
                                   r.items.push_back({l, [i]() { setRole(i); }});
                               }
                               pushMenu(r);
                           }});
        if (settings().apMode != AP_OFF || config.network.wifi_enabled)
            m.items.push_back({"WLAN-Signal", []() { openSignal(); }});
        m.items.push_back({"WLAN-Modus", []() {
                               Menu w;
                               w.title = "WLAN-Modus";
                               const char *names[] = {"Normal", "Access Point", "Expander"};
                               for (int i = 0; i < 3; i++) {
                                   std::string l = std::string(settings().apMode == i ? "* " : "") + tr(names[i]);
                                   w.items.push_back({l, [i]() {
                                                          std::string err;
                                                          closeMenus();
                                                          if (!setApMode((uint8_t)i, nullptr, nullptr, err)) {
                                                              message(i == AP_EXPANDER ? "WLAN im Konfigurator eintragen" : "Geht nicht", 4000);
                                                              return;
                                                          }
                                                          message("Neustart …", 3000);
                                                          rebootAtMsec = millis() + 3000;
                                                      }});
                               }
                               w.items.push_back({"Signal anzeigen", []() { openSignal(); }});
                               w.items.push_back({"Zugang anzeigen", []() {
                                                      closeMenus();
                                                      static char b[120];
                                                      snprintf(b, sizeof(b), "%s / %s", apSsid().c_str(), apPassword().c_str()); // Name / Passwort
                                                      message(b, 8000);
                                                  }});
                               pushMenu(w);
                           }});
        m.items.push_back({"Bildschirm aus nach", []() {
                               Menu b;
                               b.title = "Bildschirm aus";
                               const uint32_t secs[] = {15, 30, 60, 300, 0};
                               const char *names[] = {"15 s", "30 s", "1 min", "5 min", "nie"};
                               for (int i = 0; i < 5; i++) {
                                   uint32_t v = secs[i];
                                   b.items.push_back({names[i], [v]() { setScreen(v); }});
                               }
                               pushMenu(b);
                           }});
        m.items.push_back({settings().saver ? "Schoner ausschalten" : "Schoner: Uhr", []() {
                               settings().saver = settings().saver ? 0 : 1;
                               saveSettings();
                               closeMenus();
                               message(settings().saver ? "Schoner: Uhr" : "Schoner: aus");
                           }});
        m.items.push_back({"Energie", []() {
                               Menu e;
                               e.title = "Energie";
                               bool save = config.power.is_power_saving;
                               e.items.push_back({std::string(save ? "" : "* ") + "Normal", []() { setSaving(false); }});
                               e.items.push_back({std::string(save ? "* " : "") + "Sparen (Schlaf)", []() { setSaving(true); }});
                               e.items.push_back({std::string("Akku-Hinweis: ") + battNoteName(settings().battNote), []() {
                                                      settings().battNote = (settings().battNote + 1) % 4;
                                                      saveSettings();
                                                      menus.back().items.back().label = std::string("Akku-Hinweis: ") + battNoteName(settings().battNote);
                                                      lastDraw = 0;
                                                  }});
                               pushMenu(e);
                           }});
        m.items.push_back({english() ? "Sprache: Deutsch" : "Sprache: English", []() {
                               setEnglish(!english());
                               closeMenus();
                               message(english() ? "Sprache: English" : "Sprache: Deutsch");
                           }});
        addUpdateItem(m);
        m.items.push_back({"Neustart", []() {
                               closeMenus();
                               message("Neustart …", 3000);
                               rebootAtMsec = millis() + 1500;
                           }});
    } else {
        m.title = "Menü";
        m.items.push_back({"SOS senden", []() { startSosCountdown(); }});
        m.items.push_back({"Ping senden", []() {
                               closeMenus();
                               message(sendPing() ? "Ping gesendet" : "Senden geht nicht");
                           }});
        m.items.push_back({settings().radioMode == RADIO_KIRA ? "Funk: zu Meshtastic" : "Funk: zu Kira-Funk",
                           []() { switchRadio(); }});
        m.items.push_back({"Bildschirm aus", []() {
                               closeMenus();
                               display->displayOff();
                               screenOn = false;
                           }});
    }
    pushMenu(m);
}

static void drawSettings()
{
    SSD1306Wire &d = *display;
    statusBar("Einstellungen");
    d.setTextAlignment(TEXT_ALIGN_LEFT);
    char l[64];
    snprintf(l, sizeof(l), tr("Funk: %s").c_str(), tr(radioModeName(settings().radioMode)).c_str());
    d.drawString(0, 13, l);
    snprintf(l, sizeof(l), tr("Rolle: %s").c_str(), tr(roleName()).c_str());
    d.drawString(0, 24, l);
    wifiText(l, sizeof(l));
    d.drawString(0, 35, l);
    uint32_t off = screenOffMs();
    if (config.power.is_power_saving)
        snprintf(l, sizeof(l), "%s", tr("Energie: sparen").c_str());
    else if (!off)
        snprintf(l, sizeof(l), tr("Bildschirm: immer an").c_str());
    else if (off < 60000)
        snprintf(l, sizeof(l), tr("Bildschirm aus nach %lu s").c_str(), (unsigned long)(off / 1000));
    else
        snprintf(l, sizeof(l), tr("Bildschirm aus nach %lu min").c_str(), (unsigned long)(off / 60000));
    d.drawString(0, 46, l);
}

static void draw()
{
    SSD1306Wire &d = *display;
    d.clear();
    d.setColor(WHITE);
    if (saverOn && holdMs < 1500 && sos == SOS_OFF) {
        // alle 30 s an eine andere Stelle, damit nichts einbrennt
        uint32_t slot = millis() / 30000;
        int x = 20 + (int)((slot * 37) % 88), y = (int)((slot * 23) % 40);
        char t[8];
        d.setTextAlignment(TEXT_ALIGN_CENTER);
        d.setFont(ArialMT_Plain_16);
        clockText(t, sizeof(t));
        d.drawString(x, y, t);
        if (kiraMessages && kiraMessages->unread()) {
            d.setFont(ArialMT_Plain_10);
            char n[24];
            snprintf(n, sizeof(n), tr("%d neu").c_str(), kiraMessages->unread());
            d.drawString(x, y + 18, n);
        }
    } else if (holdMs >= 1500) {
        d.setTextAlignment(TEXT_ALIGN_CENTER);
        d.setFont(ArialMT_Plain_16);
        d.drawString(64, 14, tr("Ausschalten").c_str());
        d.setFont(ArialMT_Plain_10);
        d.drawString(64, 34, tr("weiter halten …").c_str());
        uint32_t held = holdMs - 1500 > 2000 ? 2000 : holdMs - 1500;
        d.drawRect(4, 50, 120, 8);
        d.fillRect(4, 50, held * 120 / 2000, 8);
    } else if (millis() < toastUntil) {
        d.setTextAlignment(TEXT_ALIGN_CENTER);
        d.setFont(ArialMT_Plain_16);
        d.drawStringMaxWidth(64, 18, 124, toast);
    } else if (sos != SOS_OFF) {
        drawSos();
    } else if (sigOn) {
        drawSignal();
    } else if (!menus.empty()) {
        drawMenu();
    } else {
        switch (page) {
        case P_START:
            drawStart();
            break;
        case P_MSGS:
            drawMsgs();
            break;
        case P_NODES:
            drawNodes();
            break;
        case P_STATUS:
            drawStatus();
            break;
        case P_SET:
            drawSettings();
            break;
        }
    }
    d.display();
}

static void shortPress()
{
    bool wasOff = !screenOn || saverOn;
    wake();
    if (sigOn && sos == SOS_OFF) { // jede Taste beendet die Signalanzeige
        sigOn = false;
        lastDraw = 0;
        return;
    }
    if (sos == SOS_COUNT) { // jede Taste bricht den Countdown ab
        sos = SOS_OFF;
        message("SOS abgebrochen", 2000);
        return;
    }
    if (sos == SOS_ACTIVE)
        return; // nur lang drücken beendet
    if (wasOff)
        return; // erster Druck weckt nur
    if (!menus.empty()) {
        Menu &m = menus.back();
        m.sel = (m.sel + 1) % (int)m.items.size();
    } else if (page == P_NODES && nodeCount() > 4 && scroll + 4 < nodeCount()) {
        scroll += 4;
    } else {
        scroll = 0;
        int i = 0;
        while (i < nSeq && seq[i] != page)
            i++;
        page = seq[(i + 1) % nSeq];
    }
    lastDraw = 0;
}

static void doublePress()
{
    bool wasOff = !screenOn || saverOn;
    wake();
    if (sigOn && sos == SOS_OFF) { // jede Taste beendet die Signalanzeige
        sigOn = false;
        lastDraw = 0;
        return;
    }
    if (sos == SOS_COUNT) { // jede Taste bricht den Countdown ab
        sos = SOS_OFF;
        message("SOS abgebrochen", 2000);
        return;
    }
    if (sos == SOS_ACTIVE)
        return; // nur lang drücken beendet
    if (wasOff)
        return;
    if (!menus.empty()) {
        menus.pop_back(); // eine Ebene zurück
    } else {
        scroll = 0;
        int i = 0;
        while (i < nSeq && seq[i] != page)
            i++;
        page = seq[(i + nSeq - 1) % nSeq]; // vorherige Seite
    }
    lastDraw = 0;
}

static void longPress()
{
    bool wasOff = !screenOn || saverOn;
    wake();
    if (sigOn && sos == SOS_OFF) { // jede Taste beendet die Signalanzeige
        sigOn = false;
        lastDraw = 0;
        return;
    }
    if (sos == SOS_COUNT) { // jede Taste bricht den Countdown ab
        sos = SOS_OFF;
        message("SOS abgebrochen", 2000);
        return;
    }
    if (sos == SOS_ACTIVE) {
        stopSos();
        return;
    }
    if (wasOff)
        return;
    if (menus.empty()) {
        openPageMenu();
    } else {
        Menu &m = menus.back();
        auto act = m.items[m.sel].act; // Kopie: die Aktion darf Menüs ändern
        act();
    }
    lastDraw = 0;
}

static void powerOff()
{
    SSD1306Wire &d = *display;
    d.clear();
    d.setTextAlignment(TEXT_ALIGN_CENTER);
    d.setFont(ArialMT_Plain_16);
    d.drawString(64, 14, tr("Aus").c_str());
    d.setFont(ArialMT_Plain_10);
    d.drawString(64, 38, tr("PRG drücken = an").c_str());
    d.display();
    delay(1200);
    d.displayOff();
    shutdownAtMsec = millis() + 300;
}

// Taste PRG (GPIO 0): kurz / lang / sehr lang
static constexpr uint32_t LONG_MS = 600;
static constexpr uint32_t OFF_MS = 3500;
static constexpr uint32_t DOUBLE_MS = 300; // zweiter Druck innerhalb dieser Zeit = Doppelklick

class OledThread : public concurrency::OSThread
{
  public:
    OledThread() : OSThread("KiraOled", 20) {}

  protected:
    int32_t runOnce() override
    {
        buttonLoop();
        uiLoop();
        return 20;
    }

  private:
    bool btnDown = false;
    bool offDone = false;
    uint32_t btnSince = 0;
    uint32_t clickAt = 0; // kurzer Druck wartet auf einen zweiten (Doppelklick)

    void holding(uint32_t ms)
    {
        if (ms >= 1500)
            wake();
        if ((ms >= 1500) != (holdMs >= 1500) || ms >= 1500)
            lastDraw = 0;
        holdMs = ms;
    }

    void buttonLoop()
    {
        bool down = digitalRead(BUTTON_PIN) == LOW;
        uint32_t now = millis();
        if (clickAt && !down && now - clickAt > DOUBLE_MS) {
            clickAt = 0;
            shortPress();
        }
        if (down && !btnDown) {
            btnDown = true;
            powerFSM.trigger(EVENT_PRESS); // im Sparmodus wach bleiben
            btnSince = now;
        } else if (down && btnDown) {
            uint32_t held = now - btnSince;
            holding(held);
            if (held >= OFF_MS && !offDone) {
                offDone = true;
                LOG_INFO("[Kira] Ausschalten (PRG)");
                powerOff();
            }
        } else if (!down && btnDown) {
            btnDown = false;
            uint32_t held = now - btnSince;
            holding(0);
            if (held < 40 || offDone)
                return; // Prellen
            if (held < LONG_MS) {
                if (clickAt) {
                    clickAt = 0;
                    doublePress();
                } else {
                    clickAt = now ? now : 1;
                }
            } else if (held < 1500) {
                if (clickAt) { // kurzer Druck davor zählt noch als „weiter“
                    clickAt = 0;
                    shortPress();
                }
                longPress();
            }
            // 1,5–3,5 s: Ausschalten abgebrochen
        }
    }

    void uiLoop()
    {
        if (offDone)
            return;
        updateAutoCheck(); // mit WLAN: 10 s nach dem Verbinden, dann alle 12 h
        static uint32_t lastWifiTick = 0;
        if (millis() - lastWifiTick >= 1000) { // gemerkte WLANs, Access Point / Expander, Live-Standort und WLAN-Ortung
            lastWifiTick = millis();
            wifiTick();
            liveTick();
        }
        // SOS: Countdown, dann wiederholt senden
        if (sos == SOS_COUNT) {
            wake();
            if (millis() - sosAt >= settings().sosDelay * 1000UL)
                startSos();
            else if (millis() - lastDraw > 200)
                lastDraw = 0;
        } else if (sos == SOS_ACTIVE) {
            wake();
            if (millis() - sosLastSend >= settings().sosRepeat * 1000UL)
                sendSos();
        }
        // SOS von einem anderen Gerät
        static uint16_t sosSeen = 0;
        if (kiraMessages && kiraMessages->sos().starts != sosSeen) {
            sosSeen = kiraMessages->sos().starts;
            if (kiraMessages->sos().active) {
                std::string t = tr("SOS von ") + nameOf(kiraMessages->sos().from) + "!";
                message(t.c_str(), 10000);
                powerFSM.trigger(EVENT_PRESS);
            }
        }
        // Akku schwach: Hinweis bei 15 % und 5 %, danach alle 10 min (nicht am USB)
        static uint32_t lastLowWarn = 0;
        static int lastLowLevel = 101;
        int bat = batteryPercent();
        bool usb = onPower();
        if (bat >= 0 && !usb && bat <= 15) {
            int level = bat <= 5 ? 5 : 15;
            if (level < lastLowLevel || millis() - lastLowWarn > 600000UL) {
                lastLowLevel = level;
                lastLowWarn = millis();
                char t[32];
                snprintf(t, sizeof(t), tr("Akku schwach: %d %%").c_str(), bat);
                message(t, 4000);
            }
        } else if (bat > 20 || usb) {
            lastLowLevel = 101;
        }
        // Akku hat beim Laden die gewählte Schwelle erreicht: einmal je Ladevorgang sagen
        static uint32_t battHintAt = 0;
        if (Throttle::hasElapsed(battHintAt, 5000)) {
            battHintAt = millis();
            if (takeBatteryHint()) {
                char t[80];
                if (bat >= 100)
                    snprintf(t, sizeof(t), "Akku ist voll. Bitte abstecken, das schont ihn.");
                else
                    snprintf(t, sizeof(t), "Akku hat %d %%. Bitte abstecken, das schont ihn.", bat);
                message(t, 30000);
            }
        }
        if (sigOn) { // Signalanzeige: Bildschirm bleibt an, zweimal pro Sekunde messen
            wake();
            sigSample();
        }
        if (kiraMessages && screenOn && page == P_MSGS && menus.empty())
            kiraMessages->markRead(); // gesehen
        int prog = updateProgress();
        static int lastProg = -2;
        if (prog >= 0 && (prog != lastProg || millis() + 500 > toastUntil)) { // Update läuft: Fortschritt zeigen
            lastProg = prog;
            char t[32];
            snprintf(t, sizeof(t), tr("Update %d %%").c_str(), prog);
            message(t, 1000);
        }
        if (checkingSince) {
            const UpdateInfo &u = updateInfo();
            if (u.state == UpdState::AVAILABLE || u.state == UpdState::NONE || u.state == UpdState::ERROR) {
                checkingSince = 0;
                if (u.state == UpdState::AVAILABLE) {
                    std::string t = "Neu: v" + u.latest + " (Status-Menü)";
                    message(t.c_str(), 3000);
                } else if (u.state == UpdState::NONE)
                    message("Aktuell", 2000);
                else
                    message(("Fehler: " + u.error).c_str(), 3000);
            } else if (millis() - checkingSince > 60000)
                checkingSince = 0;
        }
        // neue Nachricht: Bildschirm an, Nachrichtenseite zeigen
        if (msgCount()) {
            const KiraMessage &m = kiraMessages->get(0);
            if (!m.outgoing && m.atMs != lastMsgAt) {
                lastMsgAt = m.atMs;
                wake();
                menus.clear();
                if (pageOn(P_MSGS))
                    page = P_MSGS;
                lastDraw = 0;
            }
        }
        uint32_t off = screenOffMs();
        if (screenOn && !saverOn && off && millis() - lastInput > off && holdMs == 0) {
            menus.clear();
            if (settings().saver) { // Schoner: Uhr gedimmt, springt gegen Einbrennen
                saverOn = true;
                display->setContrast(1);
                lastDraw = 0;
            } else {
                display->displayOff();
                screenOn = false;
            }
        }
        // Gerät suchen (Ortung im Programm): Hinweis zeigen und LED blinken lassen wie bei SOS
        static uint16_t findSeen = 0;
        static uint32_t findUntil = 0;
        if (findSeq() != findSeen) {
            findSeen = findSeq();
            uint32_t sek = findSeconds();
            findUntil = sek ? millis() + sek * 1000 : 0;
            if (sek)
                message("Gerät wird gesucht", sek * 1000);
            else
                toastUntil = 0;
        }
        if (findUntil && (int32_t)(millis() - findUntil) >= 0)
            findUntil = 0;
        static uint32_t lastLed = 0;
        if (millis() - lastLed >= 1000) {
            lastLed = millis();
            bool sosIn = kiraMessages && kiraMessages->sos().active && millis() - kiraMessages->sos().atMs < 30 * 60 * 1000UL;
            ledTick(sos == SOS_ACTIVE || sosIn || findUntil, false);
        }
        if (screenOn && millis() - lastDraw > (saverOn ? 5000u : 250u)) {
            lastDraw = millis();
            draw();
        }
    }
};

void oledSetup()
{
    loadDesign();
    pinMode(BUTTON_PIN, INPUT_PULLUP);
    // VEXT (Strom fürs OLED) und RESET_OLED macht schon main.cpp
    display = new SSD1306Wire(0x3c, I2C_SDA, I2C_SCL, GEOMETRY_128_64);
    display->init();
    display->flipScreenVertically();
    display->clear();
    display->setTextAlignment(TEXT_ALIGN_CENTER);
    display->setFont(ArialMT_Plain_16);
    display->drawString(64, 16, "ThinkKira SX");
    display->setFont(ArialMT_Plain_10);
    display->drawString(64, 38, "v" THINKKIRA_VERSION);
    display->display();
    lastInput = millis();
    if (msgCount())
        lastMsgAt = kiraMessages->get(0).atMs;
    designChanged();
    new OledThread();
}

} // namespace ThinkKira
#endif
