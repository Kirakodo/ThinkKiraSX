// SPDX-License-Identifier: GPL-3.0-only
#ifdef THINKKIRA
#include "KiraSaver.h"
#include "configuration.h"
#include <string.h>

namespace ThinkKira
{

const char *saverStyleName(uint8_t s)
{
    static const char *const N[] = {"Uhr", "Logo", "Eigenes Bild", "Bild mit Uhr", "Infos", "Eigener Text"};
    return s < SAVER_STYLES ? N[s] : "Uhr";
}

// Reihenfolge der gemeinsamen Auswahl: Uhr, 4 × Logo (ohne/Uhr/Uhr+Datum/Name+Akku), Bild, Bild+Uhr, Infos, Text
static const char *const CHOICE[SAVER_CHOICES] = {"Uhr",          "Logo",        "Logo + Uhr", "Logo + Uhr + Datum", "Logo + Name + Akku",
                                                  "Eigenes Bild", "Bild + Uhr", "Infos",      "Eigener Text"};

uint8_t saverChoice(uint8_t style, uint8_t logo)
{
    if (style == SAVER_LOGO)
        return 1 + (logo & 3);
    return style == SAVER_CLOCK ? 0 : style < SAVER_STYLES ? style + 3 : 0;
}

void saverFromChoice(uint8_t choice, uint8_t &style, uint8_t &logo)
{
    choice %= SAVER_CHOICES;
    if (choice >= 1 && choice <= 4) {
        style = SAVER_LOGO;
        logo = (uint8_t)((logo & 0x10) | (choice - 1));
    } else
        style = choice == 0 ? SAVER_CLOCK : (uint8_t)(choice - 3);
}

const char *saverChoiceName(uint8_t choice)
{
    return CHOICE[choice % SAVER_CHOICES];
}

} // namespace ThinkKira
#endif
