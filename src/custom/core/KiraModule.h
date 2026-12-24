// ThinkKira – Befehlskanal auf eigenem Port 287 (Text, Felder mit "|" getrennt).
//
// Vom angeschlossenen Client (Konfigurator über USB/Bluetooth):
//   "wifiscan"          -> je Netz "w|<rssi>|<offen 0/1>|<ssid>", danach "w|end|<anzahl>"
//   "get"               -> "m|<meshtastic|kira>|<version>"
//   "upd" / "upd|check" / "upd|go" -> "u|<zustand>|<installiert>|<neueste>|<fehler>" (Fern-Update per WLAN, "go" installiert)
//   "upd|lan|http://<IP im Heimnetz>:<Port>/….bin" -> Update aus dem Heimnetz (ThinkKira-Programm, ohne Internet)
//   "info"              -> "i|version|gps v1/v2|flashKB|flashBuildKB|appKB|appSlotKB|fsUsedKB|psramEfuseMB|psramKB|heapKB|akku%|mV|usb"
//                          und "f|fsTotalKB"
//   "mode|<meshtastic|kira>" -> "m|…", danach Neustart (nur bei Änderung)
//   "stats"             -> "s|rxGut|rxFehler|tx|weitergeleitet|pings|pongs",
//                          je gehörtem Paket "h|<von hex>|<rssi>|<snr>|<vor s>",
//                          je Reichweitentest "r|<nr>|<von hex>|<rssi dort>|<snr dort>|<rssi hier>|<snr hier>|<vor s>", "s|end"
//   "c|<Befehl>"       -> Textkonsole wie am USB-Kabel (KiraCli.h): "c|zeile\nzeile …", zuletzt "c|end"
//   "ping"              -> sendet Ping an direkte Nachbarn, Antwort kommt als "r|…"
// Über Funk (nur zwischen ThinkKira-Geräten, direkte Nachbarn, hop_limit 0):
//   "ping|<nr>"  -> Antwort "pong|<nr>|<rssi>|<snr>" an den Absender
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <string>
#include "KiraCli.h"
#include "custom/features.h"
#include "mesh/SinglePortModule.h"

namespace ThinkKira
{
constexpr meshtastic_PortNum KIRA_PORTNUM = (meshtastic_PortNum)287;

class KiraModule : public SinglePortModule
{
  public:
    KiraModule() : SinglePortModule("thinkkira", KIRA_PORTNUM) {}
    bool sendPing(); // auch von Konsole/Bildschirm nutzbar
    void replyNow(const char *text); // sofort, bei voller Warteschlange zum Handy über die Ausgangs-Warteschlange
    bool sendRaw(const char *text);  // direkt in die Warteschlange zum Handy (nur KiraOutbox/replyNow)
    // Diagnose (im Konfigurator-Fehlerprotokoll): Befehle empfangen, Antworten verzögert/verloren
    uint32_t statCmds = 0, statDeferred = 0, statDropped = 0;
    int32_t updTick(); // Fern-Update: Ergebnis der Suche abwarten (KiraUpdWatch)

    void reply(const char *text);
    void updConsole(bool install, CliOut out); // „update“ in der Textkonsole

  protected:
    ProcessMessage handleReceived(const meshtastic_MeshPacket &mp) override;

  private:
    void handleLocal(char *cmd);
    void handleRemote(const meshtastic_MeshPacket &mp, char *cmd);
    void sendRadio(uint32_t to, const char *text);
    void wifiScan();
    void sendStats();
    void sendMode();
    void sendSos();
    void sendSaver();
    void sendInfo();
    void updCommand(const char *cmd);
    void updReply(const char *state, const char *err);
    void updStart(const char *url = nullptr);
    uint8_t updWant = 0; // 1 = Ergebnis melden, 2 = danach installieren
    uint32_t updSince = 0;
    CliOut updOut = nullptr; // Textkonsole wartet auf das Ergebnis
    uint32_t lastPongMs = 0;
    bool pingFromClient = false;
};

extern KiraModule *kiraModule;
// Gerät suchen (Ortung im ThinkKira-Programm): Befehl find|sekunden, find|0 = aus (ab 0.8.4)
uint16_t findSeq();     // zählt Anfragen; die Oberfläche blinkt bei einer neuen
uint32_t findSeconds(); // Dauer der letzten Anfrage, 0 = Suchen beenden
void setupModule();
void renameDefaultOwner(); // „Meshtastic abcd“ → „ThinkKira abcd“
} // namespace ThinkKira
