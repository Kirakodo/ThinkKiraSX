// ThinkKira – erkennt am Spannungsverlauf, ob der Akku lädt. Für Geräte ohne Kabel-Erkennung (SX):
// Beim Anstecken springt die Akkuspannung um etwa 50–100 mV nach oben, beim Abziehen wieder herunter.
// Je Minute zählt der höchste Wert, damit kurze Einbrüche beim Senden nicht stören.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stdint.h>

namespace ThinkKira
{
class ChargeDetector
{
  public:
    static constexpr int STEP_MV = 40;      // so weit muss die Spannung springen
    static constexpr int SURE_MV = 4210;    // darüber gilt der Strom wie bisher immer als angesteckt
    static constexpr uint32_t SLOT_MS = 60000;

    // Mit jedem Messwert aufrufen (auch öfter). true = Strom ist dran
    bool update(uint32_t now, int mv)
    {
        if (mv <= 0)
            return on;
        if (!started) {
            started = true;
            slotAt = now;
            slotMax = mv;
        }
        if (!on && mv > SURE_MV)
            toggle(true, mv, false);
        if (now - slotAt < SLOT_MS) {
            if (mv > slotMax)
                slotMax = mv;
            return on;
        }
        minute(slotMax);
        slotAt = now;
        slotMax = mv;
        return on;
    }

  private:
    static constexpr int N = 6; // Vergleich mit den letzten Minuten
    bool started = false, on = false;
    bool bySwing = false; // am Sprung erkannt, nicht nur an der hohen Spannung
    uint32_t slotAt = 0;
    int slotMax = 0, peak = 0, hits = 0;
    int last[N] = {0};
    int count = 0, pos = 0;

    void toggle(bool v, int mv, bool swing)
    {
        on = v;
        bySwing = swing;
        hits = count = pos = 0;
        peak = mv;
    }

    void minute(int mv)
    {
        if (on) {
            if (mv > peak)
                peak = mv;
            hits = mv <= SURE_MV && (!bySwing || mv <= peak - STEP_MV) ? hits + 1 : 0;
            if (hits >= 2)
                toggle(false, mv, false);
            return;
        }
        // zweitniedrigster Wert: eine einzelne Minute mit viel Funkverkehr zählt nicht als Ausgangswert
        int low = mv, second = mv;
        for (int i = 0; i < count; i++) {
            if (last[i] < low) {
                second = low;
                low = last[i];
            } else if (last[i] < second)
                second = last[i];
        }
        if (mv >= second + STEP_MV) {
            if (++hits >= 2)
                toggle(true, mv, true);
            return;
        }
        hits = 0;
        last[pos] = mv;
        pos = (pos + 1) % N;
        if (count < N)
            count++;
    }
};
} // namespace ThinkKira
