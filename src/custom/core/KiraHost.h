// ThinkKira – Gerätename fürs WLAN: so steht das Gerät im Router (DHCP-Name), z. B. „ThinkKira M5Nr1“ → ThinkKira-M5Nr1.
// Datei ist in ThinkKiraM5 und ThinkKiraSX gleich.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace ThinkKira
{
constexpr size_t HOST_NAME_SIZE = 32; // mehr übernimmt der WLAN-Treiber nicht (31 Zeichen + Ende)

// Erlaubt sind nur Buchstaben, Ziffern und Bindestrich. Umlaute werden ausgeschrieben, alles andere wird zum Bindestrich.
// Ohne brauchbaren oder mit altem Standardnamen („Meshtastic abcd“): ThinkKira-<id>.
inline void wifiHostName(const char *longName, uint16_t id, char *out, size_t size)
{
    char standard[24];
    snprintf(standard, sizeof(standard), "Meshtastic %04x", id);
    size_t n = 0;
    bool gap = false;
    if (strcmp(longName, standard) != 0) {
        for (const uint8_t *p = (const uint8_t *)longName; *p; p++) {
            char one[2] = {(char)*p, 0};
            const char *add = nullptr;
            if ((*p >= 'a' && *p <= 'z') || (*p >= 'A' && *p <= 'Z') || (*p >= '0' && *p <= '9')) {
                add = one;
            } else if (*p == 0xC3 && p[1]) {
                switch (*++p) {
                case 0xA4: add = "ae"; break;
                case 0xB6: add = "oe"; break;
                case 0xBC: add = "ue"; break;
                case 0x84: add = "Ae"; break;
                case 0x96: add = "Oe"; break;
                case 0x9C: add = "Ue"; break;
                case 0x9F: add = "ss"; break;
                }
            }
            if (!add) {
                gap = true;
                continue;
            }
            size_t need = strlen(add) + (gap && n ? 1 : 0);
            if (n + need >= size)
                break;
            if (gap && n)
                out[n++] = '-';
            gap = false;
            memcpy(out + n, add, strlen(add));
            n += strlen(add);
        }
    }
    out[n] = 0;
    if (!n)
        snprintf(out, size, "ThinkKira-%04x", id);
}
} // namespace ThinkKira
