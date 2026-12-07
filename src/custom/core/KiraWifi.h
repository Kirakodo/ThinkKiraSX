// ThinkKira – gemerkte WLANs: Jedes WLAN, mit dem sich das Gerät verbunden hat, wird gespeichert (/kira/wifi.txt,
// bis zu 8, zuletzt genutztes zuerst). Findet das Gerät sein eingestelltes WLAN nicht, sucht es ein gemerktes in der
// Nähe und verbindet sich damit.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#ifdef THINKKIRA
#include <stdint.h>
#include <string>
#include <vector>

namespace ThinkKira
{
constexpr int WIFI_SAVED_MAX = 8;
void wifiTick();                           // aus der Oberflächen-Schleife (etwa jede Sekunde)
std::vector<std::string> wifiSaved();      // Namen der gemerkten WLANs
bool wifiForget(int i);                    // gemerktes WLAN löschen
bool wifiSet(int i, const char *ssid, const char *psk, bool keepPsk); // i < 0: neu (hinten); keepPsk: Passwort behalten
std::string wifiCurrent();                 // verbundenes WLAN, sonst leer
std::string wifiSavedBlob();              // alle gemerkten WLANs „ssid<TAB>psk\n…“ (für den Updater)
bool wifiUseSaved();                       // kein WLAN eingestellt: erstes gemerktes übernehmen; false = keins da

// Zugangspunkt: 0 aus, 1 Access Point (eigenes WLAN ohne Router), 2 Expander (eigenes WLAN, Internet über das eingestellte)
enum ApMode : uint8_t { AP_OFF = 0, AP_ONLY = 1, AP_EXPANDER = 2 };
const char *apModeName(uint8_t m);  // „aus“, „Access Point“, „Expander“
std::string apSsid();               // Name des eigenen WLANs
std::string apPassword();           // Passwort des eigenen WLANs
std::string apStatus();             // z. B. „an, 2 Geräte, 192.168.4.1“
// Speichert Modus/Name/Passwort (leer = unverändert) und stellt das WLAN passend; false + err bei ungültigen Werten.
// Danach ist ein Neustart nötig (macht der Aufrufer).
bool setApMode(uint8_t m, const char *ssid, const char *psk, std::string &err);
} // namespace ThinkKira
#endif
