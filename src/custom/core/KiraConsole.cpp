// ThinkKira – Textbefehle über USB-Seriell
// SPDX-License-Identifier: GPL-3.0-only
#ifdef THINKKIRA

#include "KiraConsole.h"
#include "KiraCli.h"
#include "KiraSystem.h"
#include "configuration.h"
#include "custom/features.h"
#ifdef THINKKIRA_SX
#include "custom/ui/KiraOled.h"
#endif

#include <string.h>

namespace ThinkKira
{

#if MESHTASTIC_EXCLUDE_GPS
// SX ohne GPS: die Abfragen aus GPS.cpp gibt es dann nicht
bool gpsSearching()
{
    return false;
}
uint32_t gpsNextSearchMs()
{
    return 0;
}
// schnelles GPS gab es für Navigation, Karte und Track (nur M5)
void gpsFastFor(uint32_t) {}
bool gpsFast()
{
    return false;
}
bool gpsTrackOnly()
{
    return false;
}
#endif

#if CUSTOM_FEATURE_SERIAL_CONSOLE

static char line[420]; // lang genug für „kira design D|…“
static uint16_t lineLen = 0;

static void handleLine(char *s)
{
    while (*s == ' ' || *s == '\t')
        s++;
    const bool kira = !strncmp(s, "kira", 4) && (!s[4] || s[4] == ' ');
    if (kira)
        for (s += 4; *s == ' ';)
            s++;
    if (kira && !strcmp(s, "flash"))
        logPartitions();
#ifdef THINKKIRA_SX
    else if (kira && !strncmp(s, "design", 6) && (s[6] == 0 || s[6] == ' ')) {
        // Designer auf devsven.de: Antwort als reine Textzeilen V|version und D|… (wie 0.1.3)
        const char *arg = s[6] ? s + 7 : "";
        if (!strcmp(arg, "reset"))
            oledResetDesign();
        else if (*arg && !oledSetDesign(arg)) {
            Serial.println("E|design ungültig");
            return;
        }
        char d[400];
        oledDesignLine(d, sizeof(d));
        Serial.printf("V|%s\n%s\n", THINKKIRA_VERSION, d);
    }
#endif
    else
        cliSerial(s, kira); // Befehle siehe KiraCli.cpp, „help“ geht auch ohne „kira“
}

void consoleFeed(uint8_t c)
{
    if (c == '\r' || c == '\n') {
        if (lineLen) {
            line[lineLen] = 0;
            handleLine(line);
            lineLen = 0;
        }
        return;
    }
    if (c < 0x20 || c == 0x7f) { // Steuerzeichen: Zeile verwerfen (UTF-8 wie ä, ö, ü ist erlaubt)
        lineLen = 0;
        return;
    }
    if (lineLen < sizeof(line) - 1)
        line[lineLen++] = (char)c;
}

#else
void consoleFeed(uint8_t) {}
#endif

} // namespace ThinkKira

#endif
