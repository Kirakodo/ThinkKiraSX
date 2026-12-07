// ThinkKira – Bildschirmschoner: Stil und Auswahl (Konfigurator, Befehl „ss|…“).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#ifdef THINKKIRA
#include <stdint.h>
#include <string>

namespace ThinkKira
{
enum SaverStyle : uint8_t { SAVER_CLOCK, SAVER_LOGO, SAVER_IMAGE, SAVER_IMAGE_CLOCK, SAVER_INFO, SAVER_TEXT, SAVER_STYLES };
const char *saverStyleName(uint8_t s);
// Eine gemeinsame Auswahl „Schoner: …“ aus Stil und Logo-Zusatz (Bit 0–1 von saverLogo)
constexpr uint8_t SAVER_CHOICES = 9;
uint8_t saverChoice(uint8_t style, uint8_t logo);
void saverFromChoice(uint8_t choice, uint8_t &style, uint8_t &logo); // Bit 4 (dunkel) bleibt erhalten
const char *saverChoiceName(uint8_t choice);
} // namespace ThinkKira
#endif
