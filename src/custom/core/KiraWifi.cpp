// SPDX-License-Identifier: GPL-3.0-only
#ifdef THINKKIRA
#include "KiraWifi.h"
#include "FSCommon.h"
#include "NodeDB.h"
#include "SPILock.h"
#include "KiraSettings.h"
#include "configuration.h"
#include "main.h"
#if HAS_WIFI
#include "mesh/wifi/WiFiAPClient.h"
#include <WiFi.h>
#include <esp_netif.h>
#include <esp_wifi.h>
#endif
#include <string.h>

namespace ThinkKira
{
static const char *PATH = "/kira/wifi.txt";
struct Net {
    std::string ssid, psk;
};
static std::vector<Net> nets;
static bool loaded = false;

static void load()
{
    loaded = true;
    nets.clear();
#ifdef FSCom
    std::string t;
    {
        concurrency::LockGuard g(spiLock);
        File f = FSCom.open(PATH, FILE_O_READ);
        if (f) {
            size_t n = f.size();
            for (size_t i = 0; i < n && i < 4096; i++)
                t += (char)f.read();
            f.close();
        }
    }
    // Zeile: ssid<TAB>passwort
    size_t pos = 0;
    while (pos < t.size() && nets.size() < WIFI_SAVED_MAX) {
        size_t nl = t.find('\n', pos);
        std::string l = t.substr(pos, nl == std::string::npos ? std::string::npos : nl - pos);
        pos = nl == std::string::npos ? t.size() : nl + 1;
        size_t tab = l.find('\t');
        if (tab == std::string::npos || !tab)
            continue;
        nets.push_back({l.substr(0, tab), l.substr(tab + 1)});
    }
#endif
}

static void save()
{
#ifdef FSCom
    std::string t;
    for (const Net &n : nets)
        t += n.ssid + "\t" + n.psk + "\n";
    concurrency::LockGuard g(spiLock);
    FSCom.mkdir("/kira");
    File f = FSCom.open(PATH, FILE_O_WRITE);
    if (f) {
        f.print(t.c_str());
        f.close();
    }
#endif
}

// Verbundenes WLAN vorne einreihen (neu oder mit geändertem Passwort)
static void remember(const char *ssid, const char *psk)
{
    if (!ssid[0] || strpbrk(ssid, "\t\n") || strpbrk(psk, "\t\n"))
        return;
    if (!nets.empty() && nets[0].ssid == ssid && nets[0].psk == psk)
        return;
    for (size_t i = 0; i < nets.size(); i++)
        if (nets[i].ssid == ssid) {
            nets.erase(nets.begin() + i);
            break;
        }
    nets.insert(nets.begin(), {ssid, psk});
    if (nets.size() > WIFI_SAVED_MAX)
        nets.resize(WIFI_SAVED_MAX);
    save();
    LOG_INFO("[Kira] WLAN gemerkt: %s (%u gespeichert)", ssid, (unsigned)nets.size());
}

std::vector<std::string> wifiSaved()
{
    if (!loaded)
        load();
    std::vector<std::string> v;
    for (const Net &n : nets)
        v.push_back(n.ssid);
    return v;
}

bool wifiForget(int i)
{
    if (!loaded)
        load();
    if (i < 0 || i >= (int)nets.size())
        return false;
    nets.erase(nets.begin() + i);
    save();
    return true;
}

bool wifiSet(int i, const char *ssid, const char *psk, bool keepPsk)
{
    if (!loaded)
        load();
    size_t ls = strlen(ssid), lp = strlen(psk);
    if (!ls || ls > 32 || lp > 63 || (lp && lp < 8) || strpbrk(ssid, "\t\n|") || strpbrk(psk, "\t\n"))
        return false;
    if (i >= (int)nets.size())
        i = -1;
    for (int k = 0; k < (int)nets.size(); k++) // gleicher Name schon gemerkt
        if (k != i && nets[k].ssid == ssid) {
            if (i < 0) { // neu → den vorhandenen ändern
                i = k;
            } else {     // umbenannt auf einen vorhandenen Namen → den anderen ersetzen
                nets.erase(nets.begin() + k);
                if (k < i)
                    i--;
            }
            break;
        }
    if (i < 0 || i >= (int)nets.size()) {
        if (nets.size() >= WIFI_SAVED_MAX || keepPsk)
            return false;
        nets.push_back({ssid, psk});
    } else {
        std::string old = nets[i].ssid;
        nets[i].ssid = ssid;
        if (!keepPsk)
            nets[i].psk = psk;
#if HAS_WIFI
        if (old == config.network.wifi_ssid) { // eingestelltes WLAN geändert: auch die Einstellung, neu verbinden
            strncpy(config.network.wifi_ssid, nets[i].ssid.c_str(), sizeof(config.network.wifi_ssid) - 1);
            strncpy(config.network.wifi_psk, nets[i].psk.c_str(), sizeof(config.network.wifi_psk) - 1);
            nodeDB->saveToDisk(SEGMENT_CONFIG);
            needReconnect = true;
            if (wifiReconnect)
                wifiReconnect->setIntervalFromNow(0);
        }
#endif
    }
    save();
    return true;
}

std::string wifiSavedBlob()
{
    if (!loaded)
        load();
    std::string t;
    for (const Net &n : nets)
        t += n.ssid + "\t" + n.psk + "\n";
    return t;
}

bool wifiUseSaved()
{
#if HAS_WIFI
    if (config.network.wifi_ssid[0])
        return true;
    if (!loaded)
        load();
    if (nets.empty())
        return false;
    strncpy(config.network.wifi_ssid, nets[0].ssid.c_str(), sizeof(config.network.wifi_ssid) - 1);
    config.network.wifi_ssid[sizeof(config.network.wifi_ssid) - 1] = 0;
    strncpy(config.network.wifi_psk, nets[0].psk.c_str(), sizeof(config.network.wifi_psk) - 1);
    config.network.wifi_psk[sizeof(config.network.wifi_psk) - 1] = 0;
    return true;
#else
    return false;
#endif
}

std::string wifiCurrent()
{
#if HAS_WIFI
    if (config.network.wifi_enabled && WiFi.status() == WL_CONNECTED)
        return WiFi.SSID().c_str();
#endif
    return "";
}

// Ohne Verbindung der Reihe nach die gemerkten WLANs (und das eingestellte) probieren, je 30 s.
// Bis 0.8.13 wurde stattdessen nach WLANs gesucht; die Suche scheiterte aber fast immer, weil Meshtastic
// währenddessen ständig neu verbindet (ESP32: Suche geht nicht, solange die Station verbindet).
// Der Wechsel gilt erst nur im Speicher; gespeichert wird das WLAN erst, wenn die Verbindung steht.
// ---------------------------------------------------------------- Zugangspunkt (Access Point / Expander)

const char *apModeName(uint8_t m)
{
    return m == AP_ONLY ? "Access Point" : m == AP_EXPANDER ? "Expander" : "aus";
}

std::string apSsid()
{
    if (settings().apSsid[0])
        return settings().apSsid;
    char b[24];
    snprintf(b, sizeof(b), "ThinkKira-%04x", nodeDB ? (unsigned)(nodeDB->getNodeNum() & 0xffff) : 0u);
    return b;
}

std::string apPassword()
{
    return settings().apPsk[0] ? settings().apPsk : "thinkkira";
}

#if HAS_WIFI
static bool apUp = false, natUp = false;
#endif

std::string apStatus()
{
    uint8_t m = settings().apMode;
    if (!m)
        return "aus";
#if HAS_WIFI
    if (!apUp)
        return "startet …";
    char b[64];
    int n = WiFi.softAPgetStationNum();
    snprintf(b, sizeof(b), "an, %d %s, %s", n, n == 1 ? "Gerät" : "Geräte", WiFi.softAPIP().toString().c_str());
    std::string r = b;
    if (m == AP_EXPANDER)
        r += natUp ? ", Internet ok" : ", wartet auf WLAN";
    return r;
#else
    return "kein WLAN";
#endif
}

bool setApMode(uint8_t m, const char *ssid, const char *psk, std::string &err)
{
    Settings &s = settings();
    if (m > AP_EXPANDER) {
        err = "Modus 0–2";
        return false;
    }
    if (ssid && *ssid && (strlen(ssid) >= sizeof(s.apSsid) || strpbrk(ssid, "|\n"))) {
        err = "Name 1–32 Zeichen ohne |";
        return false;
    }
    if (psk && *psk && (strlen(psk) < 8 || strlen(psk) >= sizeof(s.apPsk) || strpbrk(psk, "|\n"))) {
        err = "Passwort 8–63 Zeichen ohne |";
        return false;
    }
    if (m == AP_EXPANDER && !config.network.wifi_ssid[0]) {
        err = "Für den Expander zuerst das WLAN eintragen (Konfigurator → WLAN)";
        return false;
    }
    if (ssid && *ssid)
        strcpy(s.apSsid, ssid);
    if (psk && *psk)
        strcpy(s.apPsk, psk);
    s.apMode = m;
    saveSettings();
    // Access Point allein: WLAN-Station aus (sonst sucht Meshtastic dauernd ein Netz). Expander: Station an.
    if (m == AP_ONLY && config.network.wifi_enabled)
        config.network.wifi_enabled = false;
    else if (m == AP_EXPANDER)
        config.network.wifi_enabled = true;
    nodeDB->saveToDisk(SEGMENT_CONFIG);
    LOG_INFO("[Kira] WLAN-Zugangspunkt -> %s (%s)", apModeName(m), apSsid().c_str());
    return true;
}

#if HAS_WIFI
// Expander: Weiterleitung (NAT) ins eingestellte WLAN und dessen DNS an die eigenen Geräte verteilen
static void startNat()
{
    esp_netif_t *ap = esp_netif_get_handle_from_ifkey("WIFI_AP_DEF");
    esp_netif_t *sta = esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
    if (!ap || !sta) {
        LOG_WARN("[Kira] Expander: Netzschnittstellen fehlen");
        return;
    }
    esp_netif_dns_info_t dns;
    if (esp_netif_get_dns_info(sta, ESP_NETIF_DNS_MAIN, &dns) == ESP_OK) {
        esp_netif_dhcps_stop(ap);
        esp_netif_set_dns_info(ap, ESP_NETIF_DNS_MAIN, &dns);
        uint8_t offerDns = 0x02; // OFFER_DNS (dhcpserver_options.h)
        esp_netif_dhcps_option(ap, ESP_NETIF_OP_SET, ESP_NETIF_DOMAIN_NAME_SERVER, &offerDns, sizeof(offerDns));
        esp_netif_dhcps_start(ap);
    }
#if CONFIG_LWIP_IPV4_NAPT
    esp_err_t e = esp_netif_napt_enable(ap);
    LOG_INFO("[Kira] Expander: Weiterleitung %s", e == ESP_OK ? "an" : "fehlgeschlagen");
    natUp = e == ESP_OK;
#else
    LOG_WARN("[Kira] Expander: Firmware ohne NAT gebaut");
#endif
}

static void apTick()
{
    uint8_t m = settings().apMode;
    if (!m)
        return;
    if (!apUp) {
        if (millis() < 8000) // Meshtastic richtet das WLAN zuerst ein
            return;
        std::string ssid = apSsid(), pw = apPassword();
        if (!WiFi.softAP(ssid.c_str(), pw.c_str())) {
            LOG_WARN("[Kira] Access Point %s startet nicht", ssid.c_str());
            return;
        }
        WiFi.setSleep(false); // als Zugangspunkt kein Funk-Stromsparen
        apUp = true;
        LOG_INFO("[Kira] %s %s an, Adresse %s", apModeName(m), ssid.c_str(), WiFi.softAPIP().toString().c_str());
        if (m == AP_ONLY)
            kiraNetServices(); // Konfigurator per WLAN: https://192.168.4.1
    }
    if (m == AP_EXPANDER && !natUp && WiFi.status() == WL_CONNECTED) {
        static uint32_t lastTry = 0;
        if (!lastTry || millis() - lastTry > 30000) {
            lastTry = millis() | 1;
            startNat();
        }
    }
}
#endif

void wifiTick()
{
#if HAS_WIFI
    apTick();
    static bool wasUp = false, switched = false;
    static uint32_t downSince = 0;
    static int next = 0;
    static std::string origSsid, origPsk; // eingestelltes WLAN vor dem ersten Wechsel
    if (!loaded)
        load();
    if (!config.network.wifi_enabled) {
        wasUp = false;
        downSince = 0;
        return;
    }
    uint32_t now = millis();
    if (WiFi.status() == WL_CONNECTED) {
        if (!wasUp) { // einmal pro Verbindung
            remember(config.network.wifi_ssid, config.network.wifi_psk);
            if (switched) {
                nodeDB->saveToDisk(SEGMENT_CONFIG);
                LOG_INFO("[Kira] WLAN %s verbunden und als eingestelltes gespeichert", config.network.wifi_ssid);
            }
            switched = false;
            origSsid.clear();
            next = 0;
        }
        wasUp = true;
        downSince = 0;
        return;
    }
    wasUp = false;
    if (!downSince)
        downSince = now ? now : 1;
    if (now - downSince < 30000)
        return;
    downSince = now;
    // Kandidaten: gemerkte WLANs (zuletzt genutzte zuerst), dazu das ursprünglich eingestellte
    if (!switched) {
        origSsid = config.network.wifi_ssid;
        origPsk = config.network.wifi_psk;
    }
    std::vector<Net> cand = nets;
    bool hasOrig = origSsid.empty();
    for (const Net &n : cand)
        hasOrig |= n.ssid == origSsid;
    if (!hasOrig)
        cand.insert(cand.begin(), {origSsid, origPsk});
    if (cand.size() < 2 && (cand.empty() || cand[0].ssid == config.network.wifi_ssid))
        return; // nichts anderes zu probieren
    for (size_t k = 0; k < cand.size(); k++) {
        const Net &n = cand[(next + k) % cand.size()];
        if (n.ssid == config.network.wifi_ssid && cand.size() > 1)
            continue;
        next = (int)((next + k + 1) % cand.size());
        LOG_INFO("[Kira] WLAN %s nicht erreichbar, probiere %s", config.network.wifi_ssid, n.ssid.c_str());
        strncpy(config.network.wifi_ssid, n.ssid.c_str(), sizeof(config.network.wifi_ssid) - 1);
        config.network.wifi_ssid[sizeof(config.network.wifi_ssid) - 1] = 0;
        strncpy(config.network.wifi_psk, n.psk.c_str(), sizeof(config.network.wifi_psk) - 1);
        config.network.wifi_psk[sizeof(config.network.wifi_psk) - 1] = 0;
        switched = true;
        needReconnect = true;
        if (wifiReconnect)
            wifiReconnect->setIntervalFromNow(0);
        break;
    }
#endif
}

} // namespace ThinkKira
#endif
